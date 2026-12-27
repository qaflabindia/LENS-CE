export function TypingDots() {
    return (
        <div className="flex items-center gap-1 px-0.5 py-1">
            {[0, 150, 300].map((delay, i) => (
                <span
                    key={i}
                    className="w-1.5 h-1.5 rounded-full bg-slate-500 animate-bounce"
                    style={{ animationDelay: `${delay}ms`, animationDuration: '1.2s' }}
                />
            ))}
        </div>
    );
}
