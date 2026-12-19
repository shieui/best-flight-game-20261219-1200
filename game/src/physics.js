// The flight model: a forgiving arcade simulation with real trade-offs.
// Throttle buys speed, speed buys lift and climb, banking turns the nose,
// and flying slowly near the ground stalls. Fuel and hull turn each sortie
// into decisions: boost now or save fuel for the landing pattern?
import { PLANE, RUNWAY, clamp, approach, wrapAngle } from './config.js';
import { groundHeight, onRunway, terrainHeight } from './world.js';

export function createPlane(course) {
  return {
    x: RUNWAY.x, y: RUNWAY.elevation + 2.2, z: RUNWAY.z + 360, // south end, facing north
    heading: 0, pitch: 0, roll: 0,
    speed: 0, vy: 0, throttle: 0,
    fuel: course.fuel, hull: 100,
    onGround: true, airborne: false, stalled: false,
    boost: false, braking: false,
    gForce: 1, windX: 0, windZ: 0,
  };
}

// Advance the aircraft one step. `input` is {pitch, roll, yaw, throttle,
// boost, brake} with pitch/roll/yaw in [-1,1] and throttle a rate in [-1,1].
// Returns events the game layer reacts to: 'liftoff', 'touchdown',
// 'hard-landing', 'crash', 'splash' (or null).
export function stepFlight(plane, input, dt, course, time) {
  const events = [];
  plane.throttle = clamp(plane.throttle + input.throttle * dt * 0.55, 0, 1);
  plane.boost = input.boost && plane.fuel > 0 && !plane.onGround;
  plane.braking = input.brake;

  // --- attitude -----------------------------------------------------------
  const authority = clamp(plane.speed / 46, 0.25, 1); // sluggish when slow
  const targetRoll = input.roll * 1.02;
  plane.roll = approach(plane.roll, plane.onGround ? 0 : targetRoll, 3.2, dt);
  const maxPitch = plane.onGround ? 0.16 : 0.58;
  let targetPitch = input.pitch * maxPitch;
  if (plane.stalled) targetPitch = -0.34; // nose drops in a stall
  plane.pitch = approach(plane.pitch, targetPitch, 2.6 * authority + 0.6, dt);

  // Banking turns the aircraft; rudder adds a little direct yaw. Turn rate
  // falls off at high speed, so fast flight needs planning.
  if (!plane.onGround) {
    const turn = Math.sin(plane.roll) * 0.62 * clamp(58 / Math.max(plane.speed, 20), 0.55, 1.5);
    plane.heading = wrapAngle(plane.heading + (turn + input.yaw * 0.22) * dt);
  } else if (plane.speed > 4) {
    plane.heading = wrapAngle(plane.heading + input.yaw * 0.35 * dt);
  }
  plane.gForce = 1 / Math.max(0.35, Math.cos(plane.roll));

  // --- speed, lift, stall ---------------------------------------------------
  const engineSpeed = plane.onGround && plane.throttle < 0.03
    ? 0
    : 14 + plane.throttle * 84 + (plane.boost ? 26 : 0);
  const dragSpeed = engineSpeed - Math.sin(plane.pitch) * 46; // climbing costs speed
  const accel = plane.onGround ? 0.34 : 0.22;
  plane.speed = approach(plane.speed, clamp(dragSpeed, 0, PLANE.maxSpeed), accel, dt);
  if (plane.braking) plane.speed = approach(plane.speed, plane.onGround ? 0 : 34, 0.9, dt);
  if (plane.onGround && plane.throttle < 0.05) {
    plane.speed = approach(plane.speed, 0, 0.5, dt); // rolling resistance
    if (plane.speed < 0.4) plane.speed = 0;
  }

  plane.stalled = !plane.onGround && plane.speed < PLANE.stallSpeed;
  const liftSink = plane.stalled ? (PLANE.stallSpeed - plane.speed) * 0.85 : 0;
  plane.vy = Math.sin(plane.pitch) * plane.speed - liftSink;
  if (plane.onGround) plane.vy = Math.max(0, plane.vy);

  // --- fuel -----------------------------------------------------------------
  if (plane.throttle > 0.02) {
    plane.fuel = Math.max(0, plane.fuel - dt * (0.10 + plane.throttle * 0.30 + (plane.boost ? 0.85 : 0)));
    if (plane.fuel <= 0) plane.throttle = 0;
  }

  // --- wind (storm course gusts across the route) ---------------------------
  const gust = course.wind ? Math.sin(time * 0.7) * 0.6 + Math.sin(time * 1.9 + 2) * 0.4 : 0;
  plane.windX = course.wind * gust;
  plane.windZ = course.wind * 0.35 * Math.cos(time * 0.5);

  // --- integrate position -----------------------------------------------------
  const fx = Math.sin(plane.heading), fz = -Math.cos(plane.heading);
  const horiz = Math.cos(plane.pitch) * plane.speed;
  plane.x += (fx * horiz + plane.windX) * dt;
  plane.z += (fz * horiz + plane.windZ) * dt;
  plane.y += plane.vy * dt;
  plane.y = Math.min(plane.y, 900); // soft ceiling

  // --- ground contact ---------------------------------------------------------
  const ground = groundHeight(plane.x, plane.z);
  const restY = ground + 2.2;
  if (plane.onGround || plane.y <= restY) {
    const overWater = terrainHeight(plane.x, plane.z) < 0.6 && !onRunway(plane.x, plane.z, 6);
    const gentle = plane.vy > -7.5 && Math.abs(plane.roll) < 0.5;
    if (plane.onGround) {
      // Rolling: the wheels stay on the surface until rotate speed, however
      // hard the pilot pulls. Rolling into the sea at speed is a splash.
      plane.y = restY;
      plane.vy = 0;
      if (overWater && plane.speed > 16) {
        events.push('splash');
      } else if (plane.speed >= PLANE.rotateSpeed && plane.pitch > 0.05) {
        plane.onGround = false;
        plane.airborne = true;
        plane.y = restY + 0.5;
        events.push('liftoff');
      }
    } else if (overWater && plane.speed > 16) {
      events.push('splash');
      plane.y = restY;
    } else if (!gentle || plane.vy < -13) {
      events.push('crash');
      plane.y = restY;
    } else {
      // A landing: firm arrivals bend the airframe a little.
      if (plane.vy < -4.2) {
        plane.hull -= Math.round((-plane.vy - 4.2) * 7);
        events.push('hard-landing');
      } else {
        events.push('touchdown');
      }
      plane.onGround = true;
      plane.y = restY;
      plane.pitch = approach(plane.pitch, 0, 6, dt);
      if (!onRunway(plane.x, plane.z, 4) && plane.speed > 30) {
        plane.hull -= 12; // rough-field arrival
        events.push('rough-field');
      }
    }
  } else if (plane.y > restY + 3) {
    plane.onGround = false;
    plane.airborne = true;
  }
  return events;
}

// How well a stopped aircraft has finished the sortie: parked on the runway,
// slow, upright. Used to end the mission once every gate is delivered.
export function parkedOnRunway(plane) {
  return plane.onGround && plane.speed < 6 && onRunway(plane.x, plane.z, 10);
}
