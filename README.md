# CrowBound (`Valdecuervo`)

A mobile-first, ultra-optimized **2.5D Procedural Survival Colony & Living Society Web Game** built with strict TypeScript, PixiJS v8 WebGL2, deterministic 20 Hz Web Worker SoA simulation, custom WebGL2 shaders, procedural offscreen-baked atlases, and procedural Web Audio.

## Core Pillars

- **Living Autonomous Citizens & Organic AI:** 6 physiological/psychological needs, 11 dynamic emotions, symmetric social affinity, 32-slot circular episodic memory per citizen, role switching, no-idle Utility AI, and deterministic Village Theater events.
- **Religions, Weapons & Chosen Ones (`Elegidos`):** Three emergent faiths (`Culto del Alba`, `Senda del Roble`, `Orden del Hierro`), a village Shrine (`Santuario`), Smithy weapon forging (`Hierro`, `Espada`, `Lanza`, `Arco`, `Báculo Sagrado`), and up to 2 player-appointed **Elegidos** capable of invoking 4 Faith-powered miracles.
- **Frontier Mines, Torch Expeditions & Horse-Drawn Carriages:** Coordinated group expeditions marching with burning torches alongside animated horse-drawn ore wagons with rotating spoked wheels to mine frontier iron and stone.
- **Hostile Raiders, Pets, Wildlife & Rival Tribes:** Bandits raiding stockpiles with weapons and torches, barking guard dogs, morale-lifting cats, riverbank-drinking deer, defensive boars, torch-wary wolves, and diplomatic neighboring tribes.
- **Visible Hand-Held Items & Physical Shaders:** Citizens visibly carry logs, stone, iron ore, fish, meat, food, pelts, torches, tools, and weapons in their hands; 2.5D normal-mapped day/night lighting with volumetric multi-layer fires; and a custom WebGL2 water shader with real-time concentric contact ripples whenever any entity, carriage, deer, projectile, or tap touches water.
- **Closed-Loop Double-Entry Economy & Strict Determinism:** Zero magic resource spawning, byte-identical 10,000-tick fixed-seed determinism, and atomic `v2` IndexedDB saves with `.backup` rotation and corrupt quarantine.
- **Hybrid AI Orchestration:** Same-origin `/api/llm/v1/chat/completions` Vercel Function proxy (powered by TokenRouter `deepseek/deepseek-v4.1-flash-1017-free`) with instant deterministic local Spanish fallback.

## Development

```bash
npm install
npm run dev
```

## Verification & Build

```bash
npm run typecheck
npm run test
npm run build
```

## Environment Variables (Server-Side Only)

Configure in `.env.local` (local dev/preview) or Vercel Project Environment Variables:

- `LLM_API_KEY`: Upstream LLM provider API key (kept strictly server-side; never bundled into client assets).
- `LLM_API_BASE`: Upstream OpenAI-compatible base URL (defaults to `https://api.tokenrouter.com/v1`).
- `LLM_MODEL`: Model identifier (defaults to `deepseek/deepseek-v4.1-flash-1017-free`).
