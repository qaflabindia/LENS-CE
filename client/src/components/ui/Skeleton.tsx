import React from 'react';
import { cn } from "../../lib/utils";

interface SkeletonProps {
    className?: string;
}

const Skeleton: React.FC<SkeletonProps> = ({ className }) => {
    return (
        <div
            className={cn(
                "animate-pulse bg-white/[0.05] rounded-xl overflow-hidden relative",
                className
            )}
        >
            <div className="absolute inset-x-0 inset-y-0 bg-gradient-to-r from-transparent via-white/[0.03] to-transparent skeleton-shine" />
        </div>
    );
};

export default Skeleton;
