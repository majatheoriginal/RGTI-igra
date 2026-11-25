import { quat, vec3 } from "gl-matrix";
import { Transform } from "./components/Transform.ts";
import type { Entity } from "./Entity.ts";
import type { FirstPersonController } from "./FirstPersonController.ts";

/**
 * Logika igre: interakcije igralca s predmeti (žlica, kasneje ključ, vrata ...).
 * main.ts skrbi le za nalaganje scene in zanko, vse "pravila igre" so tukaj.
 */
export class Game {
    private controller: FirstPersonController;
    private camera: Entity;
    private spoon: Entity;

    spoonPickup = false;   // ali igralec drži žlico

    pickupDistance = 0.9;  // največja vodoravna razdalja za pobiranje predmetov
    pickupAngle = 0.8;     // kako natančno moramo gledati proti predmetu (kosinus kota)

    constructor(controller: FirstPersonController, camera: Entity, spoon: Entity) {
        this.controller = controller;
        this.camera = camera;
        this.spoon = spoon;
    }

    // tukaj se koda zažene vsak frame (dt = čas od prejšnjega frama)
    update(_dt: number) {
        // --- POBIRANJE ŽLICE (tipka E) --- //
        if (this.controller.wasPressed("KeyE") && !this.spoonPickup && this.isLookingAt(this.spoon)) {
            this.spoonPickup = true;
            console.log("Spoon picked up!");
        }

        // --- ŽLICA V ROKI --- //
        if (this.spoonPickup) {
            this.holdInHand(this.spoon);
        }
    }

    /**
     * Ali je predmet dovolj blizu in ali gledamo proti njemu.
     * Razdaljo merimo vodoravno (od stopal), da lahko pobiramo tudi predmete na tleh.
     */
    private isLookingAt(object: Entity): boolean {
        const objectPosition = object.getComponent(Transform)!.location;

        // smer od igralca proti predmetu (višinsko razliko ignoriramo)
        const directionToObject = vec3.sub(vec3.create(), objectPosition, this.controller.feet);
        directionToObject[1] = 0;
        const distance = vec3.length(directionToObject);
        if (distance < 0.0001) {
            return true; // stojimo točno nad predmetom
        }
        vec3.normalize(directionToObject, directionToObject);

        // skalarni produkt: 1 = gledamo naravnost proti predmetu
        const looking = vec3.dot(this.controller.forward, directionToObject);

        return distance < this.pickupDistance && looking > this.pickupAngle;
    }

    /** Predmet postavi pred igralca, malo desno in nižje, kot da ga drži v roki. */
    private holdInHand(object: Entity) {
        const cameraTransform = this.camera.getComponent(Transform)!;
        const objectTransform = object.getComponent(Transform)!;

        const position = vec3.clone(cameraTransform.location);
        vec3.scaleAndAdd(position, position, this.controller.forward, 0.3);   // naprej
        vec3.scaleAndAdd(position, position, this.controller.right, 0.25);    // desno
        position[1] -= 0.4;                                                   // nižje

        // prek setterjev, da se matrika posodobi
        objectTransform.location = position;
        objectTransform.rotation = quat.clone(cameraTransform.rotation);
    }
}