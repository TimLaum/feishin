import type { RefObject } from 'react';
import type ReactPlayer from 'react-player';

import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';

import packageJson from '../../../../../../package.json';

import { iosStreamUrl } from '/@/renderer/features/player/audio-player/hooks/use-stream-url';
import { AudioPlayer, PlayerOnProgressProps } from '/@/renderer/features/player/audio-player/types';
import { convertToLogVolume } from '/@/renderer/features/player/audio-player/utils/player-utils';
import { nasFetch } from '/@/renderer/features/web-search/nas-fetch';
import { usePlayerStoreBase } from '/@/renderer/store';
import { logger } from '/@/renderer/utils/logger';
import { PlayerStatus } from '/@/shared/types/types';

export interface WebPlayerEngineHandle extends AudioPlayer {
    player1(): {
        ref: null | ReactPlayer;
        setVolume: (volume: number) => void;
    };
    player2(): {
        ref: null | ReactPlayer;
        setVolume: (volume: number) => void;
    };
}

interface WebPlayerEngineProps {
    isMuted: boolean;
    isTransitioning: boolean;
    loopPlayer1: boolean;
    loopPlayer2: boolean;
    onEndedPlayer1: () => void;
    onEndedPlayer2: () => void;
    onErrorPause: () => void;
    onProgressPlayer1: (e: PlayerOnProgressProps) => void;
    onProgressPlayer2: (e: PlayerOnProgressProps) => void;
    onStartedPlayer1: (player: ReactPlayer) => void;
    onStartedPlayer2: (player: ReactPlayer) => void;
    playerNum: number;
    playerRef: RefObject<null | WebPlayerEngineHandle>;
    playerStatus: PlayerStatus;
    preservesPitch: boolean;
    // iOS : un seul élément <audio> qui change de source au lieu d'en alterner deux.
    // L'écran verrouillé reste lié au premier élément joué ; alterner désynchronise
    // ses boutons (titre, position, lecture/pause). Pas d'enchaînement sans blanc.
    singleElement?: boolean;
    speed?: number;
    src1: string | undefined;
    src2: string | undefined;
    volume: number;
}

const MAX_NETWORK_RETRIES = 5;
const NETWORK_RETRY_DELAY_MS = 2000;

// Store volume is 0-100; clamp the normalized result so HTMLMediaElement.volume
// never receives a value outside [0, 1] (throws IndexSizeError in some engines)
const normalizeVolume = (volume: number) => {
    return Math.min(1, Math.max(0, volume / 100 || 0));
};

// Credits: https://gist.github.com/novwhisky/8a1a0168b94f3b6abfaa?permalink_comment_id=1551393#gistcomment-1551393
// This is used so that the player will always have an <audio> element. This means that
// player1Source and player2Source are connected BEFORE the user presses play for
// the first time. This workaround is important for Safari, which seems to require the
// source to be connected PRIOR to resuming audio context
const EMPTY_SOURCE =
    'data:audio/mp3;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU2LjM2LjEwMAAAAAAAAAAAAAAA//OEAAAAAAAAAAAAAAAAAAAAAAAASW5mbwAAAA8AAAAEAAABIADAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDV1dXV1dXV1dXV1dXV1dXV1dXV1dXV1dXV6urq6urq6urq6urq6urq6urq6urq6urq6v////////////////////////////////8AAAAATGF2YzU2LjQxAAAAAAAAAAAAAAAAJAAAAAAAAAAAASDs90hvAAAAAAAAAAAAAAAAAAAA//MUZAAAAAGkAAAAAAAAA0gAAAAATEFN//MUZAMAAAGkAAAAAAAAA0gAAAAARTMu//MUZAYAAAGkAAAAAAAAA0gAAAAAOTku//MUZAkAAAGkAAAAAAAAA0gAAAAANVVV';

// iPhone (un seul élément) : le MP3 transcodé par Navidrome (ReplayGain) arrive au fil de
// l'eau au premier passage, sans Range. iOS ne sait alors ni reprendre après une longue pause
// (il a lâché la connexion), ni avancer dans le titre, et le lecteur se fige. On recharge la
// même URL une fois le titre en cache chez Navidrome (servi en 206) et on repart au même endroit.
const isSeekable = (audio: HTMLAudioElement, time: number) => {
    for (let i = 0; i < audio.seekable.length; i++) {
        if (time >= audio.seekable.start(i) && time <= audio.seekable.end(i)) return true;
    }
    return false;
};

const isFullySeekable = (audio: HTMLAudioElement) =>
    Number.isFinite(audio.duration) &&
    audio.seekable.length > 0 &&
    audio.seekable.end(audio.seekable.length - 1) >= audio.duration - 1;

// Journal du lecteur iPhone, envoyé à l'API musique (docker logs music-download-api, « [ios] »)
// pour comprendre ce qui se passe sur le téléphone, écran verrouillé compris
const TRACE_KEY = 'feishin-ios-trace';
const trace: string[] = (() => {
    try {
        return JSON.parse(localStorage.getItem(TRACE_KEY) || '[]');
    } catch {
        return [];
    }
})();
const saveTrace = () => {
    try {
        localStorage.setItem(TRACE_KEY, JSON.stringify(trace));
    } catch {
        // stockage indisponible : le journal reste en mémoire
    }
};
const songOf = (src: string) => {
    if (!src || src.startsWith('data:')) return '-';
    const url = new URL(src, window.location.href);
    return (url.searchParams.get('id') ?? url.pathname.split('/').pop() ?? '?').slice(0, 12);
};
export const iosTrace = (event: string, audio?: HTMLAudioElement, extra = '') => {
    const state = audio
        ? ` ${songOf(audio.src)} t=${audio.currentTime.toFixed(1)} rs=${audio.readyState} ns=${audio.networkState}${audio.paused ? ' paused' : ''}`
        : '';
    trace.push(
        `${new Date().toISOString().slice(11, 23)} ${event}${state}${extra ? ' ' + extra : ''}`,
    );
    if (trace.length > 300) trace.splice(0, trace.length - 300);
    saveTrace();
};
const flushTrace = () => {
    if (!trace.length) return;
    const lines = trace.splice(0);
    saveTrace();
    nasFetch('/ios-log', {
        body: JSON.stringify({ lines, visible: document.visibilityState }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
    }).catch(() => undefined);
};

// Page maintenue active pendant une pause (iPhone). Quelques dizaines de secondes après une pause
// en arrière-plan, iOS gèle la page : plus aucune commande de l'écran verrouillé n'est exécutée
// avant le retour dans l'appli (vu au journal de Tim le 2026-12-10, limite WebKit), même la
// Lecture faite par iOS sur l'élément. Un contexte Web Audio joue un souffle inaudible (-80 dB) :
// iOS garde la page active, sans que l'écran verrouillé le prenne pour la musique (un silence
// joué par l'élément y faisait avancer le temps et afficher « en lecture »). Démarré dans le
// geste de Lecture (exigence d'iOS), mis en veille 15 min après une pause.
const HOLD_MS = 15 * 60 * 1000;
let keepAlive: AudioContext | null = null;
let holdTimer: null | ReturnType<typeof setTimeout> = null;

const startKeepAlive = () => {
    if (holdTimer) {
        clearTimeout(holdTimer);
        holdTimer = null;
    }
    try {
        if (!keepAlive) {
            keepAlive = new AudioContext();
            const buffer = keepAlive.createBuffer(1, keepAlive.sampleRate, keepAlive.sampleRate);
            const data = buffer.getChannelData(0);
            for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 1e-4;
            const source = keepAlive.createBufferSource();
            source.buffer = buffer;
            source.loop = true;
            source.connect(keepAlive.destination);
            source.start();
            iosTrace('maintien créé');
        }
        if (keepAlive.state !== 'running') {
            keepAlive.resume().catch((e) => iosTrace('maintien-refus', undefined, String(e?.name)));
        }
    } catch (e) {
        iosTrace('maintien-erreur', undefined, String((e as Error)?.message));
    }
};

// Pause : le maintien continue, puis se met en veille (la page peut alors être gelée)
const scheduleKeepAliveSleep = () => {
    if (!keepAlive || holdTimer) return;
    holdTimer = setTimeout(() => {
        holdTimer = null;
        keepAlive?.suspend().catch(() => undefined);
        iosTrace('maintien en veille');
    }, HOLD_MS);
};

// Session audio « lecture » (iOS 17+) : par défaut « auto », qu'iOS peut couper en arrière-plan
const assertPlaybackSession = () => {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session && session.type !== 'playback') session.type = 'playback';
};

// Position visée par le rechargement en cours (un seul à la fois)
const reloading = new WeakMap<HTMLAudioElement, number>();

// Recharge la source DEMANDÉE (audio.src, pas currentSrc : juste après un changement de titre,
// currentSrc désigne encore l'ancien et on relançait le titre précédent) et repart à `time`
const reloadAt = async (audio: HTMLAudioElement, time: number, play: boolean) => {
    if (reloading.has(audio)) {
        reloading.set(audio, time);
        return;
    }
    const src = audio.src;
    if (!src || src.startsWith('data:')) return;
    reloading.set(audio, time);
    iosTrace('reload', audio, `vers=${time.toFixed(1)}`);
    // Fichier préparé par l'API musique : son adresse signée expire (24 h), il en faut une neuve
    const iosId = /\/ios\/(\w+)\.flac$/.exec(new URL(src, window.location.href).pathname)?.[1];
    const base = iosId ? await iosStreamUrl(iosId).catch(() => src) : src;
    const id = new URL(src, window.location.href).searchParams.get('id');
    if (id) await nasFetch(`/prewarm/${id}?wait=1`, { method: 'POST' }).catch(() => undefined);
    // Titre changé pendant l'attente : on n'y touche plus
    if (audio.src !== src) {
        reloading.delete(audio);
        return;
    }
    const fresh = new URL(base, window.location.href);
    fresh.searchParams.set('_r', String(Date.now()));
    const target = fresh.toString();
    const onMeta = () => {
        audio.removeEventListener('loadedmetadata', onMeta);
        if (audio.src === target) {
            const position = reloading.get(audio) ?? time;
            if (position > 0) audio.currentTime = position;
            if (play) audio.play().catch((e) => iosTrace('play-refus', audio, String(e?.name)));
        }
        reloading.delete(audio);
    };
    audio.addEventListener('loadedmetadata', onMeta);
    // URL neuve : sinon le navigateur ressert la réponse qu'il a déjà
    audio.src = target;
};

// Lecture figée : un titre qui jouait (données reçues) et dont la position ne bouge plus. Un titre
// encore en chargement (préparation sur le NAS, page ralentie par iOS) n'est PAS un blocage :
// le recharger relançait le téléchargement, en boucle.
const STALL_MS = 8000;
const LONG_PAUSE_MS = 20_000;
const MAX_RELOADS = 2;
// Titre arrêté à sa fin sans que iOS l'annonce (« ended » absent après une longue pause)
const END_MARGIN_S = 0.5;
const END_STALL_MS = 1500;

export const WebPlayerEngine = (props: WebPlayerEngineProps) => {
    const {
        isMuted,
        isTransitioning,
        loopPlayer1,
        loopPlayer2,
        onEndedPlayer1,
        onEndedPlayer2,
        onErrorPause,
        onProgressPlayer1,
        onProgressPlayer2,
        onStartedPlayer1,
        onStartedPlayer2,
        playerNum,
        playerRef,
        playerStatus,
        preservesPitch,
        singleElement = false,
        speed,
        src1,
        src2,
        volume,
    } = props;

    const player1Ref = useRef<null | ReactPlayer>(null);
    const player2Ref = useRef<null | ReactPlayer>(null);
    // En mode un seul élément, les deux emplacements désignent le même lecteur
    const slot2Ref = singleElement ? player1Ref : player2Ref;
    const networkRetryCount1 = useRef(0);
    const networkRetryCount2 = useRef(0);
    const [ReactPlayerComponent, setReactPlayerComponent] = useState<any>(null);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        let isMounted = true;

        const loadReactPlayer = async () => {
            try {
                const module = await import('react-player');
                if (isMounted) {
                    setReactPlayerComponent(() => module.default);
                    setIsLoading(false);
                }
            } catch (error) {
                console.error('Failed to load react-player:', error);
                setIsLoading(false);
            }
        };

        loadReactPlayer();

        return () => {
            isMounted = false;
        };
    }, []);

    const [internalVolume1, setInternalVolume1] = useState(() => normalizeVolume(volume));
    const [internalVolume2, setInternalVolume2] = useState(() => normalizeVolume(volume));

    useImperativeHandle<WebPlayerEngineHandle, WebPlayerEngineHandle>(playerRef, () => ({
        decreaseVolume(by: number) {
            setInternalVolume1(Math.max(0, internalVolume1 - by / 100));
            setInternalVolume2(Math.max(0, internalVolume2 - by / 100));
        },
        increaseVolume(by: number) {
            setInternalVolume1(Math.min(1, internalVolume1 + by / 100));
            setInternalVolume2(Math.min(1, internalVolume2 + by / 100));
        },
        pause() {
            player1Ref.current?.getInternalPlayer()?.pause();
            slot2Ref.current?.getInternalPlayer()?.pause();
        },
        play() {
            // iPhone : un seul élément, une pause juste avant interromprait la lecture lancée
            // dans le geste (voir l'abonnement au statut plus bas)
            if (singleElement) {
                player1Ref.current
                    ?.getInternalPlayer()
                    ?.play()
                    ?.catch(() => undefined);
                return;
            }
            player1Ref.current?.getInternalPlayer()?.pause();
            slot2Ref.current?.getInternalPlayer()?.pause();
            if (playerNum === 1) {
                player1Ref.current?.getInternalPlayer()?.play();
            } else {
                slot2Ref.current?.getInternalPlayer()?.play();
            }
        },
        player1() {
            return {
                ref: player1Ref?.current,
                setVolume: (volume: number) => setInternalVolume1(normalizeVolume(volume)),
            };
        },
        player2() {
            return {
                ref: slot2Ref?.current,
                setVolume: (volume: number) => setInternalVolume2(normalizeVolume(volume)),
            };
        },
        seekTo(seekTo: number) {
            const audio = player1Ref.current?.getInternalPlayer();
            if (singleElement && audio instanceof HTMLAudioElement) {
                if (reloading.has(audio)) {
                    reloading.set(audio, seekTo);
                    return;
                }
                // Titre en cours de chargement : saut appliqué dès qu'il est prêt
                if (audio.readyState < HTMLMediaElement.HAVE_METADATA) {
                    audio.addEventListener(
                        'loadedmetadata',
                        () => {
                            audio.currentTime = seekTo;
                        },
                        { once: true },
                    );
                    return;
                }
                iosTrace('saut', audio, `vers=${seekTo.toFixed(1)}`);
                if (!isSeekable(audio, seekTo) && !isFullySeekable(audio)) {
                    reloadAt(audio, seekTo, !audio.paused);
                    return;
                }
            }

            let type: 'fraction' | 'seconds' | undefined = undefined;

            if (seekTo < 1) {
                type = 'seconds';
            }

            playerNum === 1
                ? player1Ref.current?.seekTo(seekTo, type)
                : slot2Ref.current?.seekTo(seekTo, type);
        },
        setVolume(volume: number) {
            setInternalVolume1(normalizeVolume(volume));
            setInternalVolume2(normalizeVolume(volume));
        },
        setVolume1(volume: number) {
            setInternalVolume1(normalizeVolume(volume));
        },
        setVolume2(volume: number) {
            setInternalVolume2(normalizeVolume(volume));
        },
    }));

    const volume1 = convertToLogVolume(internalVolume1);
    const volume2 = convertToLogVolume(internalVolume2);

    const pauseBothPlayers = useCallback(() => {
        player1Ref.current?.getInternalPlayer()?.pause();
        slot2Ref.current?.getInternalPlayer()?.pause();
    }, [slot2Ref]);

    const mediaErrorLabel = (code: number | undefined) => {
        switch (code) {
            case MediaError.MEDIA_ERR_ABORTED:
                return 'ABORTED';
            case MediaError.MEDIA_ERR_DECODE:
                return 'DECODE';
            case MediaError.MEDIA_ERR_NETWORK:
                return 'NETWORK';
            case MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
                return 'SRC_NOT_SUPPORTED';
            default:
                return 'unknown';
        }
    };

    const handleOnError = (
        playerRef: React.RefObject<null | ReactPlayer>,
        onEnded: () => void,
        onErrorPause: () => void,
        networkRetryCountRef: React.RefObject<number>,
    ) => {
        return ({ target }: ErrorEvent) => {
            const { current: player } = playerRef;

            if (!player || !(target instanceof Audio)) {
                return;
            }

            // Source d'amorce (aucun titre chargé) : iOS la refuse ; la relancer en boucle
            // affichait un lecteur fantôme sur l'écran verrouillé, sans rien à jouer
            if (target.currentSrc.startsWith('data:')) {
                return;
            }

            const { error } = target;
            const code = error?.code;
            const label = mediaErrorLabel(code);

            const isNetworkError =
                code === MediaError.MEDIA_ERR_NETWORK ||
                code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED;

            if (isNetworkError) {
                if (networkRetryCountRef.current < MAX_NETWORK_RETRIES) {
                    networkRetryCountRef.current += 1;
                    logger.warn('Playback error, retrying', {
                        code,
                        label,
                        retryCount: networkRetryCountRef.current,
                    });
                    const audio = target;
                    const { currentTime: position, src } = audio;

                    // iPhone : connexion lâchée pendant une longue pause ou adresse expirée. Un
                    // simple load() relançait le titre du début
                    if (singleElement) {
                        const resumeAt = reloading.get(audio) ?? position;
                        reloading.delete(audio);
                        setTimeout(
                            () => {
                                if (audio.src !== src) return;
                                const { status } = usePlayerStoreBase.getState().player;
                                reloadAt(audio, resumeAt, status === PlayerStatus.PLAYING);
                            },
                            networkRetryCountRef.current === 1 ? 0 : NETWORK_RETRY_DELAY_MS,
                        );
                        return;
                    }

                    setTimeout(() => {
                        if (audio.src !== src) return;
                        pauseBothPlayers();
                        if (position > 0) {
                            audio.addEventListener(
                                'loadedmetadata',
                                () => {
                                    if (audio.src === src) audio.currentTime = position;
                                },
                                { once: true },
                            );
                        }
                        audio.load();
                        audio.play().catch(() => {
                            logger.error('Playback error, retries exhausted', {
                                code,
                                label,
                                retryCount: networkRetryCountRef.current,
                            });
                        });
                    }, NETWORK_RETRY_DELAY_MS);
                    return;
                }
            }

            if (code !== MediaError.MEDIA_ERR_DECODE && !isNetworkError) {
                return;
            }

            pauseBothPlayers();
            if (code === MediaError.MEDIA_ERR_DECODE) {
                logger.error('Playback decode error, skipping track', {
                    code,
                    label,
                    retryCount: networkRetryCountRef.current,
                });
                onEnded();
            } else {
                logger.error('Playback error, pausing', {
                    code,
                    label,
                    retryCount: networkRetryCountRef.current,
                });
                if (onErrorPause) {
                    onErrorPause();
                }
            }
        };
    };

    useEffect(() => {
        networkRetryCount1.current = 0;
        networkRetryCount2.current = 0;
    }, [src1, src2]);

    // iPhone : play() dans le même temps que l'appui sur Lecture. Le passage par le rendu React
    // l'appelait après coup, hors du geste : une fois la session audio rendue par iOS (pause
    // d'environ une minute), il refusait et rien ne repartait. L'abonnement au store est appelé
    // de façon synchrone par l'action du bouton, donc encore dans le geste.
    useEffect(() => {
        if (!singleElement) return undefined;
        return usePlayerStoreBase.subscribe(
            (state) => state.player.status,
            (status) => {
                const audio = player1Ref.current?.getInternalPlayer();
                if (!(audio instanceof HTMLAudioElement)) return;
                iosTrace(`statut ${status}`, audio, keepAlive ? `maintien=${keepAlive.state}` : '');
                if (status !== PlayerStatus.PLAYING) {
                    scheduleKeepAliveSleep();
                    return;
                }
                startKeepAlive();
                if (!audio.paused || !audio.src || audio.src.startsWith('data:')) return;
                audio.play().catch((e) => iosTrace('play-refus', audio, String(e?.name)));
            },
        );
    }, [singleElement]);

    // Événements de l'élément audio dans le journal (capture au niveau du document : react-player
    // crée l'élément plus tard, et les événements média ne remontent pas), envoi toutes les 15 s
    // et quand la page se cache
    useEffect(() => {
        if (!singleElement) return undefined;
        const events = [
            'loadstart',
            'loadedmetadata',
            'canplay',
            'playing',
            'pause',
            'waiting',
            'stalled',
            'error',
            'ended',
        ];
        const onEvent = (e: Event) => {
            const audio = e.target;
            if (!(audio instanceof HTMLAudioElement)) return;
            iosTrace(e.type, audio, e.type === 'error' ? `code=${audio.error?.code}` : '');
        };
        events.forEach((type) => document.addEventListener(type, onEvent, true));
        // Lecture/Pause de l'écran verrouillé faits par iOS sur l'élément : le store suit. La pause
        // de fin de titre (ended) n'en est pas une, l'enchaînement s'en charge ; celle d'une erreur
        // non plus, sinon la reprise revenait au bon endroit mais en pause.
        const syncStatus = (e: Event) => {
            const audio = e.target;
            if (!(audio instanceof HTMLAudioElement) || !audio.src || audio.src.startsWith('data:'))
                return;
            const status = usePlayerStoreBase.getState().player.status;
            if (e.type === 'play' && status !== PlayerStatus.PLAYING) {
                iosTrace('ios-lecture', audio);
                usePlayerStoreBase.setState((state) => {
                    state.player.status = PlayerStatus.PLAYING;
                });
            } else if (
                e.type === 'pause' &&
                !audio.ended &&
                !audio.error &&
                status === PlayerStatus.PLAYING
            ) {
                iosTrace('ios-pause', audio);
                usePlayerStoreBase.setState((state) => {
                    state.player.status = PlayerStatus.PAUSED;
                });
            }
            if (e.type === 'play') assertPlaybackSession();
        };
        document.addEventListener('play', syncStatus, true);
        document.addEventListener('pause', syncStatus, true);
        assertPlaybackSession();
        iosTrace(`démarrage v${packageJson.version}`);
        flushTrace();
        const onHide = () => {
            iosTrace(`page ${document.visibilityState}`);
            if (document.visibilityState === 'hidden') flushTrace();
            else assertPlaybackSession();
        };
        document.addEventListener('visibilitychange', onHide);
        const id = setInterval(flushTrace, 15_000);
        return () => {
            document.removeEventListener('play', syncStatus, true);
            document.removeEventListener('pause', syncStatus, true);
            events.forEach((type) => document.removeEventListener(type, onEvent, true));
            document.removeEventListener('visibilitychange', onHide);
            clearInterval(id);
        };
    }, [singleElement]);

    // Surveillance iPhone : reprise après une longue pause, lecture figée (voir reloadAt)
    const pausedAt = useRef(0);
    const onEndedRef = useRef(onEndedPlayer1);
    useEffect(() => {
        onEndedRef.current = playerNum === 1 ? onEndedPlayer1 : onEndedPlayer2;
    }, [onEndedPlayer1, onEndedPlayer2, playerNum]);
    useEffect(() => {
        if (!singleElement) return undefined;
        const audio = player1Ref.current?.getInternalPlayer();
        if (!(audio instanceof HTMLAudioElement)) return undefined;
        if (playerStatus !== PlayerStatus.PLAYING) {
            pausedAt.current = Date.now();
            return undefined;
        }
        if (
            pausedAt.current &&
            Date.now() - pausedAt.current > LONG_PAUSE_MS &&
            !isFullySeekable(audio)
        ) {
            reloadAt(audio, audio.currentTime, true);
        }
        pausedAt.current = 0;
        let last = audio.currentTime;
        let since = Date.now();
        let reloads = 0;
        // Titre chargé dans l'élément : en retard sur le store tant que l'URL du suivant n'est pas
        // prête, il ne faut alors ni recharger l'ancien ni sauter un titre de plus
        const currentId = () => usePlayerStoreBase.getState().getCurrentSong()?._uniqueId;
        let loadedId = currentId();
        // Nouveau titre ou lecture repartie : compteurs remis à zéro (événements de l'élément,
        // pas les props React, en retard sur les changements faits hors rendu)
        const reset = () => {
            last = audio.currentTime;
            since = Date.now();
        };
        const onLoadStart = () => {
            loadedId = currentId();
            reset();
        };
        const onPlaying = () => {
            reloads = 0;
            reset();
        };
        audio.addEventListener('loadstart', onLoadStart);
        audio.addEventListener('playing', onPlaying);
        const id = setInterval(() => {
            const loading = audio.readyState < HTMLMediaElement.HAVE_METADATA || audio.seeking;
            const awaitingNext = audio.src.startsWith('data:') || currentId() !== loadedId;
            if (reloading.has(audio) || loading || awaitingNext || audio.currentTime !== last) {
                reset();
            } else if (
                !audio.loop &&
                audio.currentTime >= audio.duration - END_MARGIN_S &&
                Date.now() - since > END_STALL_MS
            ) {
                // Le recharger ici le relançait du début : play() à la fin repart de zéro
                iosTrace('fin non annoncée', audio);
                reset();
                onEndedRef.current();
                // File d'un seul titre répétée : même source, rien ne la relancerait
                if (
                    currentId() === loadedId &&
                    usePlayerStoreBase.getState().player.status === PlayerStatus.PLAYING
                ) {
                    reloadAt(audio, 0, true);
                }
            } else if (Date.now() - since > STALL_MS && reloads < MAX_RELOADS) {
                reloads += 1;
                iosTrace('figé', audio);
                reset();
                reloadAt(audio, last, true);
            }
        }, 1000);
        return () => {
            clearInterval(id);
            audio.removeEventListener('loadstart', onLoadStart);
            audio.removeEventListener('playing', onPlaying);
        };
    }, [playerStatus, singleElement, isLoading]);

    // When not playing, always pause both players — even during a transition
    useEffect(() => {
        if (playerStatus !== PlayerStatus.PLAYING) {
            pauseBothPlayers();
            return;
        }
        if (isTransitioning || singleElement) {
            return;
        }
        if (playerNum === 1) {
            player2Ref.current?.getInternalPlayer()?.pause();
        } else {
            player1Ref.current?.getInternalPlayer()?.pause();
        }
    }, [isTransitioning, playerNum, playerStatus, pauseBothPlayers, singleElement]);

    useEffect(() => {
        const player1 = player1Ref.current?.getInternalPlayer();
        if (player1 && player1 instanceof HTMLAudioElement) {
            player1.preservesPitch = preservesPitch;
        }
        const player2 = player2Ref.current?.getInternalPlayer();
        if (player2 && player2 instanceof HTMLAudioElement) {
            player2.preservesPitch = preservesPitch;
        }
    }, [preservesPitch]);

    const handleOnReadyPlayer1 = useCallback(
        (player: ReactPlayer) => {
            const internal = player.getInternalPlayer();
            if (internal && internal instanceof HTMLAudioElement) {
                internal.preservesPitch = preservesPitch;
            }
            onStartedPlayer1(player);
        },
        [onStartedPlayer1, preservesPitch],
    );

    const handleOnReadyPlayer2 = useCallback(
        (player: ReactPlayer) => {
            const internal = player.getInternalPlayer();
            if (internal && internal instanceof HTMLAudioElement) {
                internal.preservesPitch = preservesPitch;
            }
            onStartedPlayer2(player);
        },
        [onStartedPlayer2, preservesPitch],
    );

    if (isLoading || !ReactPlayerComponent) {
        return <div id="web-player-engine" style={{ display: 'none' }} />;
    }

    if (singleElement) {
        const isFirst = playerNum === 1;
        const src = isFirst ? src1 : src2;
        const loop = isFirst ? loopPlayer1 : loopPlayer2;
        const onEnded = isFirst ? onEndedPlayer1 : onEndedPlayer2;

        return (
            <div id="web-player-engine" style={{ display: 'none' }}>
                <ReactPlayerComponent
                    config={{
                        file: { attributes: { crossOrigin: 'anonymous' }, forceAudio: true },
                    }}
                    controls={false}
                    height={0}
                    id="web-player-1"
                    loop={loop}
                    muted={isMuted}
                    onEnded={src && !loop ? () => onEnded() : undefined}
                    onError={handleOnError(
                        player1Ref,
                        () => onEnded(),
                        onErrorPause,
                        networkRetryCount1,
                    )}
                    onProgress={isFirst ? onProgressPlayer1 : onProgressPlayer2}
                    onReady={isFirst ? handleOnReadyPlayer1 : handleOnReadyPlayer2}
                    playbackRate={speed || 1}
                    playing={playerStatus === PlayerStatus.PLAYING}
                    progressInterval={250}
                    ref={player1Ref}
                    url={src || EMPTY_SOURCE}
                    volume={isFirst ? volume1 : volume2}
                    width={0}
                />
            </div>
        );
    }

    return (
        <div id="web-player-engine" style={{ display: 'none' }}>
            <ReactPlayerComponent
                config={{
                    file: { attributes: { crossOrigin: 'anonymous' }, forceAudio: true },
                }}
                controls={false}
                height={0}
                id="web-player-1"
                loop={loopPlayer1}
                muted={isMuted}
                onEnded={src1 && !loopPlayer1 ? () => onEndedPlayer1() : undefined}
                onError={handleOnError(
                    player1Ref,
                    () => onEndedPlayer1(),
                    onErrorPause,
                    networkRetryCount1,
                )}
                onProgress={onProgressPlayer1}
                onReady={handleOnReadyPlayer1}
                playbackRate={speed || 1}
                playing={playerNum === 1 && playerStatus === PlayerStatus.PLAYING}
                progressInterval={isTransitioning ? 10 : 250}
                ref={player1Ref}
                url={src1 || EMPTY_SOURCE}
                volume={volume1}
                width={0}
            />
            <ReactPlayerComponent
                config={{
                    file: { attributes: { crossOrigin: 'anonymous' }, forceAudio: true },
                }}
                controls={false}
                height={0}
                id="web-player-2"
                loop={loopPlayer2}
                muted={isMuted}
                onEnded={src2 && !loopPlayer2 ? () => onEndedPlayer2() : undefined}
                onError={handleOnError(
                    player2Ref,
                    () => onEndedPlayer2(),
                    onErrorPause,
                    networkRetryCount2,
                )}
                onProgress={onProgressPlayer2}
                onReady={handleOnReadyPlayer2}
                playbackRate={speed || 1}
                playing={playerNum === 2 && playerStatus === PlayerStatus.PLAYING}
                progressInterval={isTransitioning ? 10 : 250}
                ref={player2Ref}
                url={src2 || EMPTY_SOURCE}
                volume={volume2}
                width={0}
            />
        </div>
    );
};

WebPlayerEngine.displayName = 'WebPlayerEngine';
