import { useCallback, useEffect, useRef, useState } from 'react';

const MUTE_KEY = 'lens:notifications:muted';

function synthesizeWhoosh(ctx: AudioContext) {
    const duration = 0.45;
    const now = ctx.currentTime;

    // White-noise buffer
    const bufferSize = Math.ceil(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
        data[i] = Math.random() * 2 - 1;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    // Bandpass sweeps from high to low — the "whoosh" shape
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.frequency.exponentialRampToValueAtTime(320, now + duration);
    filter.Q.value = 1.8;

    // Gain envelope: fast attack, exponential decay
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start(now);
    source.stop(now + duration);
}

export function useNotificationSound() {
    const [isMuted, setIsMuted] = useState<boolean>(() => {
        try {
            return localStorage.getItem(MUTE_KEY) === 'true';
        } catch {
            return false;
        }
    });

    // Lazily created so the AudioContext is only allocated after user interaction.
    const ctxRef = useRef<AudioContext | null>(null);

    useEffect(() => {
        try {
            localStorage.setItem(MUTE_KEY, String(isMuted));
        } catch { /* storage unavailable */ }
    }, [isMuted]);

    const play = useCallback(() => {
        if (isMuted) return;
        try {
            if (!ctxRef.current || ctxRef.current.state === 'closed') {
                ctxRef.current = new AudioContext();
            }
            const ctx = ctxRef.current;
            if (ctx.state === 'suspended') {
                ctx.resume().then(() => synthesizeWhoosh(ctx));
            } else {
                synthesizeWhoosh(ctx);
            }
        } catch {
            // AudioContext not available (e.g. SSR, restricted env) — silent fail.
        }
    }, [isMuted]);

    const toggleMute = useCallback(() => setIsMuted((m) => !m), []);

    return { isMuted, toggleMute, play };
}
