// iPadOS se présente comme un Mac : on le reconnaît à l'écran tactile
export const isIOS =
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
