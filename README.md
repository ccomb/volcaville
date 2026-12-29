# Volcaville

A life cycle assessment database you walk through, as a city in 3D, on a live [Volca](https://www.volca.run) engine.

![The city seen from the air, with the volcano in the middle](docs/jetpack.jpg)

Go into "Steel, converter, low-alloyed" in BAFU 2026: 1 kg weighs 2.63 kg CO₂ eq. The widest ribbon on the floor
leads to the door "Pig iron", 76 % of the score. Go through: you are at the supplier's, and it has doors too.

## What you need

- **A Volca engine**, with a database and a method collection loaded. Volcaville holds no data and computes nothing: every name,
  amount and score comes from the engine. [Volca](https://github.com/ccomb/volca) is free software, and runs on your computer.
- A browser with WebGL 2, and Node.js to build the game.

Any database the engine reads can be visited, yours included: the page talks to your engine and to nothing else.

## How to play

![In front of a building, the card gives its score and its rank](docs/street.jpg)

| Key | What it does |
|---|---|
| WASD, ZQSD or arrows, and the mouse | walk and look |
| Shift | run |
| **Space** | tap to jump, **hold to fly with the jetpack** |
| E or click | enter the building in front of you, go through a door |
| X | out to the street |
| R | back to the previous process |
| L | inventory of the process, inside a building |
| F | get in or out of the car (Space brakes) |
| T | search for a process, then follow the route or go there at once |
| M | map of the city |
| C | lines to the suppliers and consumers of the building in front of you |
| V | impact vision: the city from blue (light) to red (heavy) |
| J | impact investigation |
| N | let time go by, until night if you like |
| H, Esc | help, pause |

On app.volca.run, the first screen and the pause menu lead back to Volca: to the page of the process whose building you are
in, or to the list of processes. On an engine of your own there is no such link, since the page does not know where Volca is.

On a touch screen: slide on the left to walk, on the right to look, hold ⬆ to fly.

### What the city says

| In the database | In the city |
|---|---|
| category, then subcategory | district, then street |
| process | building |
| rank of its score among processes of the same unit | height and colour (1 kg is never compared with 1 km) |
| obsolete process | abandoned building |
| no score | building site |
| what the process is about | giant object on the roof |
| supplier | door, with a ribbon as wide as its share of the score |
| direct emissions and resources | vats |
| consumers | doors at the far end |

The volcano is the engine.

![Inside a process: vats on the left, suppliers' doors on the right](docs/hall.jpg)

### Impact vision and impact investigation

**V** paints each building by its rank. Change the impact category in the pause menu: the city grows again, and other
districts turn red.

![The city in impact vision](docs/impact-vision.jpg)

**J** names a process whose score comes mostly from one other process, somewhere upstream. Walk from door to door until you
find it. Fewer doors, more stars.

![An impact investigation opens](docs/investigation.jpg)

![The map of the city](docs/map.jpg)

## Run

```sh
npm install
npm run dev                                        # engine on http://127.0.0.1:8080
VOLCA_ENGINE=http://127.0.0.1:8099 npm run dev     # or elsewhere
```

The impact categories are those of the first method collection that knows climate change; without one, the engine's plain
indicators.

| Command | |
|---|---|
| `npm test` | the logic |
| `npm run build && npm run e2e` | a visit in Chrome, on the engine |
| `npm run build && npm run hosted` | the same under the rules of a hosted engine: terms of use, limits, sleeping workspace |
| `npm run models` | rebuilds `assets/models.glb` with Blender: every model comes from `assets/models.py` |

## Put it on a site

`npm run build` writes static files to `dist/`, with relative paths: they work from any folder of a site.

The engine answers no cross-origin request, so the page calls it on its own address:

- under a workspace address, such as `/@ada/lab/city/`, it calls `/@ada/lab/api/v1`;
- anywhere else, `/api/v1`, or what `VITE_VOLCA_API=/volca/api/v1 npm run build` says.

`?db=name` opens a given database.

With an engine of your own, the web server passes these calls to it, and only these:

```nginx
location ~ ^/api/v1/(db|methods|hosting)$                                    { limit_except GET  { deny all; } proxy_pass http://127.0.0.1:8080; }
location ~ ^/api/v1/db/[^/]+/(catalogue|activity/.+)$                        { limit_except GET  { deny all; } proxy_pass http://127.0.0.1:8080; }
location ~ ^/api/v1/db/[^/]+/impacts/[^/]+/[^/]+$                            { limit_except POST { deny all; } proxy_pass http://127.0.0.1:8080; }
```

These three rules were checked against a whole visit with a small proxy written for the test, not with nginx itself.

Before opening it to the public:

- **Licence.** Everyone who visits can read every process of every loaded database. Load only databases that may be
  shown to anyone. Databases whose licence, as recorded in the engine, refuses inventories or scores are left out, and
  terms of use to accept are shown first, but an engine that knows no licence refuses nothing.
- **Load.** Each visit scores the whole database, once per impact category looked at. Set `read_only`,
  `max_concurrent_scoring` and, if wanted, `max_batch_activities` in the engine's `[hosting]`.

## Code

`src/city/` decides where everything goes, `src/player.ts` how one moves, `src/engine.ts` what the engine is asked:
no graphics there, and tests in `tests/`. `src/world/` draws the city, `src/interior.ts` the halls, `src/ui/` the
panels, and `src/game.ts` holds the state and ties them together.

## Licence

Apache License 2.0, see [LICENSE](LICENSE). Fonts: Inter, SIL Open Font License (`public/inter-license.txt`). The build writes the
licences of the libraries it bundles to `dist/licenses.txt`. The screenshots show data of
[BAFU 2026](https://www.bafu.admin.ch), under BAFU's Terms of Use.