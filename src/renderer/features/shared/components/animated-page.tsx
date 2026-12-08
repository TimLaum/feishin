import type { ReactNode, Ref } from 'react';

import clsx from 'clsx';
import { motion } from 'motion/react';
import { forwardRef } from 'react';

import styles from './animated-page.module.css';

import { useIsMobile } from '/@/renderer/hooks/use-is-mobile';
import { animationProps } from '/@/shared/components/animations/animation-props';

interface AnimatedPageProps {
    children: ReactNode;
    className?: string;
}

export const AnimatedPage = forwardRef(
    ({ children, className }: AnimatedPageProps, ref: Ref<HTMLDivElement>) => {
        const isMobile = useIsMobile();

        return (
            <motion.main
                className={clsx(styles.animatedPage, className)}
                ref={ref}
                {...{
                    ...animationProps.fadeIn,
                    // Mobile : fondu court, la courbe « anticipate » de 0,5 s y paraît lente
                    transition: isMobile
                        ? { duration: 0.15, ease: 'easeOut' }
                        : { duration: 0.5, ease: 'anticipate' },
                }}
            >
                {children}
            </motion.main>
        );
    },
);
