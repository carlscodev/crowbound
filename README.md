# CrowBound (`Valdecuervo 3D`)

A mobile-first, ultra-optimized **3D Procedural Survival Colony & Living Society Web Game** built with strict TypeScript, Three.js WebGL2, real-time soft directional shadows, sculpted procedural terrain, physical 3D water contact ripples, deterministic 20 Hz Web Worker SoA simulation, and procedural Web Audio.

## Core Pillars

- **True 3D Perspective Diorama Engine (Three.js WebGL2):** Tactile 360° orbit, inertial ground-plane pan, pinch-to-zoom, real-time soft sun/moon shadows, atmospheric horizon fog, dynamic flickering 3D fire & torch point lights, and sculpted continuous 3D terrain with worn dirt footpaths.
- **Physical 3D Water Shader:** Real 3D vertex wave displacement, Fresnel sky reflection, solar/lunar specular glints, Beer-Lambert depth absorption, dual organic caustics, shoreline foam, and live concentric contact ripples whenever citizens, animals, horse carriages, arrows, or screen taps touch the river.
- **Handcrafted 3D Architecture & Articulated Living Characters:** Multi-stage 3D medieval houses (ashlar plinths, timber framing, overhanging gable roofs, flower boxes, rising chimney smoke, warm night windows), Shrine with spinning golden relic & twin braziers, Smithy forge, frontier Mines, wind-swaying forests, articulated 3D citizens/raiders visibly carrying tools/weapons/resources/torches in their hands, antlered deer drinking at riverbanks, dogs, cats, boars, wolves, and animated horse-drawn ore carriages with rotating spoked wheels.
- **Living Society, Religions, Chosen Ones & Raiders:** 6 needs, 11 emotions, symmetric affinity, 32-slot episodic memory, 3 faiths, iron weapon forging, hostile raiders, torch-bearing mine expeditions, and up to 2 player-appointed **Elegidos** with 4 Faith-powered miracles.
- **Closed-Loop Double-Entry Economy & Strict Determinism:** Zero magic resource spawning, byte-identical 10,000-tick fixed-seed determinism, and atomic `v2` IndexedDB saves with `.backup` rotation and corrupt quarantine.
- **Hybrid AI Orchestration:** Same-origin `/api/llm/v1/chat/completions` Vercel Function proxy (powered by TokenRouter `deepseek/deepseek-v4.1-flash-1017-free`) with instant deterministic local Spanish fallback.

## Development & Verification

```bash
npm install
npm run dev
npm run typecheck
npm run test
npm run build
```

## Server-Side Environment Variables

- `LLM_API_KEY`: Upstream LLM provider API key (kept strictly server-side; never bundled into client assets).
- `LLM_API_BASE`: Upstream OpenAI-compatible base URL (defaults to `https://api.tokenrouter.com/v1`).
- `LLM_MODEL`: Model identifier (defaults to `deepseek/deepseek-v4.1-flash-1017-free`).
