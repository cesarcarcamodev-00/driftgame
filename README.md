# driftgame

A mobile-friendly 3D drifting game with realistic physics, built with TypeScript and three.js.

This is step 1, the **skidpad prototype**: one car, one open pad, a chase camera, touch controls and
live tuning sliders. The goal is to get the feel of drifting right before building tracks.

## Run it

```sh
npm install
npm run dev      # also prints a network address to open on a phone on the same Wi-Fi
npm test         # physics tests, no browser needed
npm run build    # one self-contained file: dist/index.html
```

## Controls

| | Touch | Keyboard |
|---|---|---|
| Steer | Slide left thumb | A / D or arrows |
| Gas | Right pad, higher is more | W or up |
| Brake, then reverse | Brake | S or down |
| Handbrake | Handbrake | Space |
| Clutch kick | Hold, then let go | C |
| Reset | Reset | R |

To drift: get to about 60 km/h, steer in, tap the handbrake, then get back on the gas and keep a little
steering on. More steering gives more angle, letting go straightens the car.

## How it fits together

- `src/car.ts`: the physics, with no rendering or browser code. Fixed 120 Hz steps.
- `src/driver.ts`: turns thumb position into a steering angle, including the countersteer help. It only
  moves the wheel and never changes the car's physics.
- `src/params.ts`: default tuning, slider ranges and the Casual / Street / Sim presets.
- `src/input.ts`, `src/panel.ts`: touch and keyboard input, tuning panel.
- `src/world.ts`, `src/carModel.ts`, `src/skidmarks.ts`, `src/chaseCamera.ts`: what you see.
