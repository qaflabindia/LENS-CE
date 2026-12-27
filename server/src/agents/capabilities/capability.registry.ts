import type { AgentRole } from '../types.js';
import type { AgentCapability, CapabilityHandler } from './capability.types.js';
import { TASK_CAPABILITIES } from './task.capabilities.js';
import { SKILL_CAPABILITIES } from './skill.capabilities.js';

export class CapabilityRegistry {
    private readonly capabilitiesByName: Map<string, AgentCapability>;
    private readonly handlersByName: Map<string, CapabilityHandler>;
    private readonly roleCache: Map<string, AgentCapability[]>;
    private generationCount: number;

    constructor(capabilities: AgentCapability[] = TASK_CAPABILITIES) {
        this.capabilitiesByName = new Map(
            capabilities.map((capability) => [capability.name, capability]),
        );
        this.handlersByName = new Map();
        this.roleCache = new Map();
        this.generationCount = 0;
    }

    /**
     * Self-registration entry point — mirrors nanoclaw's registerTools() pattern.
     *
     * Each capability module calls registerCapability(schema, handler) at import
     * time. The barrel (capabilities/index.ts) imports modules for their side
     * effects; the executor service calls getHandler(name) instead of switching.
     */
    registerCapability(capability: AgentCapability, handler: CapabilityHandler): void {
        if (this.capabilitiesByName.has(capability.name)) {
            this.handlersByName.set(capability.name, handler);
            this.generationCount++;
            this.roleCache.clear();
            return;
        }
        this.capabilitiesByName.set(capability.name, capability);
        this.handlersByName.set(capability.name, handler);
        this.generationCount++;
        this.roleCache.clear();
    }

    /** Look up the handler registered alongside the capability schema. */
    getHandler(name: string): CapabilityHandler | null {
        return this.handlersByName.get(name) ?? null;
    }

    listAll() {
        return Array.from(this.capabilitiesByName.values());
    }

    listForRole(role: AgentRole) {
        const cached = this.roleCache.get(role);
        if (cached) return cached;
        const capabilities = this.listAll().filter((capability) => capability.allowedRoles.includes(role));
        this.roleCache.set(role, capabilities);
        return capabilities;
    }

    listByToolset(toolset: string) {
        return this.listAll().filter((capability) => capability.toolset === toolset);
    }

    listToolsets(): string[] {
        return [...new Set(this.listAll().map((c) => c.toolset))];
    }

    get(name: string) {
        return this.capabilitiesByName.get(name) || null;
    }

    isAllowedForRole(name: string, role: AgentRole) {
        const capability = this.get(name);
        return Boolean(capability && capability.allowedRoles.includes(role));
    }

    requireForRole(name: string, role: AgentRole) {
        const capability = this.get(name);
        if (!capability) {
            throw new Error(`Unknown agent capability: ${name}`);
        }
        if (!capability.allowedRoles.includes(role)) {
            throw new Error(`Capability ${name} is not allowed for ${role}`);
        }
        return capability;
    }

    get generation(): number {
        return this.generationCount;
    }
}

export const taskCapabilityRegistry = new CapabilityRegistry([
    ...TASK_CAPABILITIES,
    ...SKILL_CAPABILITIES,
]);

/**
 * Module-level self-registration helper.
 *
 * Usage in a capability module:
 *   registerCapability({ name: 'foo', ... }, async (call, ctx) => { ... });
 */
export function registerCapability(capability: AgentCapability, handler: CapabilityHandler): void {
    taskCapabilityRegistry.registerCapability(capability, handler);
}

export const getTaskCapabilitiesForRole = (role: AgentRole) => {
    return taskCapabilityRegistry.listForRole(role);
};
