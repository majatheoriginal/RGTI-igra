import type { Component } from "../Component.ts";

/**
 * Oznaka: entiteta je ovira, skozi katero igralec ne more.
 * Velikost ovire je določena z njenim Transformom: kocka sega od -1 do 1,
 * zato je razteg (scale) kar polovična velikost škatle (kot na vajah).
 */
export class Collider implements Component {}