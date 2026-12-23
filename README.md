# Leviathan

**Type a name. Climb the living mountain it becomes.**

![A climber on the back of a leviathan](docs/climb.jpg)

Play: https://saridakisstamatischristos.github.io/Leviathan/

A name grows a sea beast about a kilometre long, with forests, wrecks and a lit city on its back. The ground breathes, rolls, dives and tries to shake you off. Break five seals, climb the neck, reach the heart, and decide whether to kill it, tame it or wake it.

- **Solo first.** Any name works. Your best climb returns as a ghost to race.
- **Daily beast.** The same one for everyone, changing at 00:00 UTC.
- **Duel by link.** `#stamatis-vs-maria` gives each of you a beast. Every seal you break makes yours strike the other.
- **No server.** A ghost is the climb itself, packed into the link.

![Waking the beast](docs/wake.jpg)

## Controls

| | Keyboard and mouse | Touch | Gamepad |
|---|---|---|---|
| Move, look | WASD, mouse | left thumb, drag right | sticks |
| Climb | walk into a wall | same | same |
| Jump, lunge | Space | Jump | A |
| Hook, let go | click or E | Hook | RB / RT |
| Brace | Shift or right button | hold Brace | LB / LT |

## How it works

Every beast is climbed before you see it. A guide with no special powers plays the real game through the same inputs you use, and its input log is a constructive proof that the climb is possible. That run also sets the guide time.

The simulation runs at a fixed 60 steps per second on integer state and avoids every maths function that browsers may round differently. This is why a climb can be sent as a list of input changes and replayed exactly elsewhere. The rules are in [docs/SPEC.md](docs/SPEC.md).

| Folder | Contents |
|---|---|
| `src/sim` | genome, terrain, motion, climber, guide, replay codec, links, bestiary |
| `src/render` | WebGPU / WebGL 2 stage, skin, sea, sky, props, figure |
| `src/audio` | synthesised score and effects |
| `src/ui`, `src/main.ts` | controls, storage, menus, HUD |

## Develop

Needs Node 22.18 or newer.

```sh
npm ci
npm run dev                    # http://localhost:8080
npm run check                  # types, tests, build
node scripts/certify.ts 300    # prove 300 random beasts
npx playwright install chromium firefox webkit
npm run e2e                    # play the built game in a browser
node scripts/parity.mjs chromium firefox webkit
```

To publish, set **Settings → Pages → Source** to **GitHub Actions**. Every push to `main` is then tested and deployed.

Changing anything in `src/sim` can change every beast and break old ghosts. If that is intended, raise `GENOME_VERSION` and `PAYLOAD_VERSION`, then run `node scripts/certify.ts --golden`.

MIT licensed. Built with [Three.js](https://threejs.org).
