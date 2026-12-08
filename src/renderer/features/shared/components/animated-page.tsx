import type { ReactNode, Ref } from 'react';

import clsx from 'clsx';
import { motion } from 'motion/react';
import { forwardRef } from 'react';

import styles from './animated-page.module.css';

import { animationProps } from '/@/shared/components/animations/animation-props';

interface AnimatedPageProps {
    children: ReactNode;
    className?: string;
}

export const AnimatedPage = forwardRef(
    ({ children, className }: AnimatedPageProps, ref: Ref<HTMLDivElement>) => {
        return (
            <motion.main
                className={clsx(styles.animatedPage, className)}
                ref={ref}
                {...{ ...animationProps.fadeIn, transition: { duration: 0.5, ease: 'anticipate' } }}
            >
                {children}
            </motion.main>
        );
    },
);
