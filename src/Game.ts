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
    private note: Entity;   //Game si mora zapomniti listek (da ve, kje je)
    private noteText: HTMLElement;  //in HTML element z besedilom (da ga lahko pokaže ali skrije)

    spoonPickup = false;   // ali igralec drži žlico

    pickupDistance = 0.9;  // največja vodoravna razdalja za pobiranje predmetov
    pickupAngle = 0.6;     // kako natančno moramo gledati proti predmetu (kosinus kota)
    readDistance = 0.9;  //kako delč lsitka mroamo biti da ga preberemo

    constructor(controller: FirstPersonController, camera: Entity, spoon: Entity , note: Entity) {
        this.controller = controller;
        this.camera = camera;
        this.spoon = spoon;
        this.note = note; //še sem raimo dodat note

        const noteText = document.getElementById("noteText");       //pišče element v htmlju z id="noteText".. da če je kej anorbe nam sporoči error...
        if (!noteText) {                // (bi delalo tudi brez)
            throw Error("Element #noteText ne obstaja v index.html!");
        }
        this.noteText = noteText;
            }

    // tukaj se koda zažene vsak frame (dt = čas od prejšnjega frama)
    update(_dt: number) {
        // --- POBIRANJE ŽLICE (tipka E) --- //
        if (this.controller.wasPressed("KeyE") && !this.spoonPickup && this.isLookingAt(this.spoon, this.pickupDistance)) {
            this.spoonPickup = true;
            console.log("Spoon picked up!");
        }

        // --- ŽLICA V ROKI --- //
        if (this.spoonPickup) {
            this.holdInHand(this.spoon);
        }
        // --- LISTEK: blizu -> pokaži besedilo, daleč -> skrij --- //
        const nearNote = this.isLookingAt(this.note, this.readDistance);            //če je ta razdalja ki smo jo izračunali (spodaj) manjša od readDistance k smo jo določili se prikaže--
        if (nearNote) {
                this.noteText.style.display = "block";
            } else {
                this.noteText.style.display = "none";
            }

        
    }


    /** ZA ŽLICO   + ZDAJ ZA NOTE
     * Ali je predmet dovolj blizu(maxDistance) in ali gledamo proti njemu.
     * Razdaljo merimo vodoravno (od stopal), da lahko pobiramo tudi predmete na tleh.
     */
    private isLookingAt(object: Entity, maxDistance: number ): boolean {        //za note smo dodal ta MaxDistance - treba povedat kolk blizu more bit igralec.. tako loh dela za žlico in note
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

        return distance < maxDistance && looking > this.pickupAngle;        //če je dovolj vlizu in če gleda v smer..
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