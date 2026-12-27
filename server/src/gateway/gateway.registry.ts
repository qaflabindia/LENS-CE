/**
 * Gateway singleton registry.
 *
 * Holds the GatewayService instance and all registered platform adapters so
 * they can be shared across routes without circular imports.
 */

import { GatewayService } from './gateway.service.js';
import { TelegramAdapter } from './adapters/telegram.adapter.js';
import { SlackAdapter } from './adapters/slack.adapter.js';
import { WhatsAppAdapter } from './adapters/whatsapp.adapter.js';
import { TeamsAdapter } from './adapters/teams.adapter.js';
import { GoogleChatAdapter } from './adapters/google-chat.adapter.js';

let gateway: GatewayService | null = null;

export function initGateway(): GatewayService {
    if (gateway) return gateway;

    gateway = new GatewayService();

    // Register all five adapters — each self-checks isConfigured() inside register()
    gateway.register(new TelegramAdapter());
    gateway.register(new SlackAdapter());
    gateway.register(new WhatsAppAdapter());
    gateway.register(new TeamsAdapter());
    gateway.register(new GoogleChatAdapter());

    const active = gateway.registeredPlatforms();
    if (active.length > 0) {
        console.log(`[gateway] Active platforms: ${active.join(', ')}`);
    } else {
        console.log('[gateway] No platform credentials configured — gateway inactive');
    }

    return gateway;
}

export function getGateway(): GatewayService | null {
    return gateway;
}
