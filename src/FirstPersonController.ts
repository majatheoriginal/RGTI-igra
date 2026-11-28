import { quat, vec3 } from "gl-matrix";
import { Transform } from "./components/Transform.ts";
import type { Entity } from "./Entity.ts";
import { aabbIntersection, getAABB, resolveAABB, type AABB } from "./Collision.ts";

/**
 * Prvoosebni igralec: miška (gledanje), WASD (hoja), Space (skok), C (počep), shift (šprint).
 * Igralec ima telo  ki stoji na `feet`. Kamera je na višini oči
 */
export class FirstPersonController {
    yaw = 0;                // levo / desno
    pitch = 0;              // gor / dol
    moveSpeed = 1.8;        // hitrost hoje (celica je majhna)
    jumpSpeed = 3.5;        // začetna hitrost skoka navzgor
    gravity = 9.81;         // pospešek navzdol (gravitacija)
    mouseSensitivity = 0.002;

    feet = vec3.fromValues(0, 0, 0);    // položaj stopal igralca
    velocity = vec3.create();           // hitrost igralca
    onGround = false;

    radius = 0.25;          // polovična širina telesa
    bodyHeight = 1.6;       // višina telesa (za trke)
    normalHeight = 1.4;     // višina oči , ko stoji
    crouchHeight = 0.75;    // višina oči  v počepu
    private eyeHeight = 1.4;
    standHeight = 1.6
    crouchBodyHeight = 0.9  //za trtke v počepu!!
    crouching=false;

    // sprint
    sprintSpeed = 3.5;
    
    maxStamina = 3;          // koliko sekund lahko šprintaš
    stamina = 3;             // trenutna stamina
    staminaRegen = 0.4;        // koliko se napolni na sekundo
    exhausted = false;

    colliders: Entity[] = [];   // ovire: stene, rešetke, postelja ...

    keys = new Set<string>();           // tipke, ki so trenutno pritisnjene
    private pressed = new Set<string>(); // tipke, pritisnjene v tej sličici

    private transform: Transform;

    constructor(cameraEntity: Entity, canvas: HTMLCanvasElement) {
        const t = cameraEntity.getComponent(Transform);
        if (!t) throw Error("Camera entity needs a Transform!");
        this.transform = t;

        // Klik na platno zajame miško (Esc jo sprosti)
        canvas.addEventListener("click", () => canvas.requestPointerLock());

        window.addEventListener("keydown", (e) => {
            if (!e.repeat) this.pressed.add(e.code);
            this.keys.add(e.code);
            if (e.code === "Space") e.preventDefault(); // preprečimo drsenje strani
        });
        window.addEventListener("keyup", (e) => this.keys.delete(e.code));

        document.addEventListener("mousemove", (e) => {
            if (document.pointerLockElement !== canvas) return;
            this.yaw -= e.movementX * this.mouseSensitivity;
            this.pitch -= e.movementY * this.mouseSensitivity;
            const limit = Math.PI / 2 - 0.01;   // ne moremo se prevrniti
            this.pitch = Math.max(-limit, Math.min(limit, this.pitch));
        });
    }

    /**
     * Ali je bila tipka pritisnjena v tej sličici (le enkrat na pritisk).
     * za akcije, kot je pobiranje predmetov (E).
     */
    wasPressed(code: string): boolean {
        return this.pressed.has(code);
    }

    /** Pokličemo na koncu vsake sličice, da pozabimo enkratne pritiske. */
    clearPressed() {
        this.pressed.clear();
    }

    /** Smer naprej (vodoravno, ne upošteva gledanja gor/dol). */
    get forward(): vec3 {
        return vec3.fromValues(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    }

    /** Smer desno od igralca. */
    get right(): vec3 {
        return vec3.fromValues(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    }

    /** Položaj oči (kamere) v koordinatah sveta. */
    get eye(): vec3 {
        return vec3.fromValues(this.feet[0], this.feet[1] + this.eyeHeight, this.feet[2]);
    }

    update(dt: number) {
        // smer premikanja glede na pritisnjene tipke
        const direction = vec3.create();
        if (this.keys.has("KeyW")) vec3.add(direction, direction, this.forward);
        if (this.keys.has("KeyS")) vec3.sub(direction, direction, this.forward);
        if (this.keys.has("KeyD")) vec3.add(direction, direction, this.right);
        if (this.keys.has("KeyA")) vec3.sub(direction, direction, this.right);
        if (vec3.length(direction) > 0) {
            vec3.normalize(direction, direction);
        }

        // POČEP: gladko spreminjamo višino TELESA IN OČI
        const wantsCrouch = this.keys.has("KeyC");
        if(wantsCrouch){
            this.crouching=true
        }else if (this.crouching && this.canStandUp()){  //vstanem le če je nad nam prostor in lahko...
            this.crouching = false
        }
        let targetHeight;
        if (this.crouching) {
            this.bodyHeight = this.crouchBodyHeight;    //če počepas se srpemeni višina...
            targetHeight = this.crouchHeight;
        } else {
            this.bodyHeight = this.standHeight;
            targetHeight = this.normalHeight;
        }
        this.eyeHeight += (targetHeight - this.eyeHeight) * Math.min(dt * 8, 1);  

        // ŠPRINT : shift in stamina
        const wantsSprint = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight");
        const moving = vec3.length(direction) > 0;
        const sprinting = wantsSprint && !this.crouching && moving && this.stamina > 0 && !this.exhausted;
        
        if (sprinting) {
        this.stamina -= dt;   // porabljamo preko casa
        } else {
            this.stamina += this.staminaRegen * dt    // polnimo s casom
        }
        this.stamina = Math.max(0, Math.min(this.maxStamina, this.stamina));   // ostane med 0 in max
        if (this.stamina <= 0) {
            this.exhausted = true;          // porabili smo vse
        } else if (this.stamina >= 1) {
            this.exhausted = false;         // dovolj odpočiti, spet lahko šprintamo
        }

        const speed = sprinting ? this.sprintSpeed : this.moveSpeed; //ce crouncha more bit movespeed
        this.velocity[0] = direction[0] * speed;
        this.velocity[2] = direction[2] * speed;
        

        


        // zasuk: najprej yaw okoli Y, nato pitch okoli X
        const qYaw = quat.setAxisAngle(quat.create(), [0, 1, 0], this.yaw);
        const qPitch = quat.setAxisAngle(quat.create(), [1, 0, 0], this.pitch);

        this.transform.location = this.eye;
        this.transform.rotation = quat.multiply(quat.create(), qYaw, qPitch);


        // SKOK: le, če stojimo na tleh
        if (this.keys.has("Space") && this.onGround &&!this.crouching) {
            this.velocity[1] = this.jumpSpeed;
        }

        // GRAVITACIJA
        this.velocity[1] -= this.gravity * dt;

        // premik
        vec3.scaleAndAdd(this.feet, this.feet, this.velocity, dt);

        // TLA (zunanja tla na višini 0)
        this.onGround = false;
        if (this.feet[1] < 0) {
            this.feet[1] = 0;
            this.velocity[1] = 0;
            this.onGround = true;
        }
 
        
        // TRKI z ovirami
        const body = this.getBodyAABB();
        for (const collider of this.colliders) {
            if (resolveAABB(this.feet, this.velocity, body, getAABB(collider))) {
                this.onGround = true; // stojimo na oviri (tla celice, postelja ...)
            }
        }
    }

    // Škatla igralčevega telesa v koordinatah sveta.
    getBodyAABB(): AABB {
        return {
            min: vec3.fromValues(
                this.feet[0] - this.radius,
                this.feet[1],
                this.feet[2] - this.radius,
            ),
            max: vec3.fromValues(
                this.feet[0] + this.radius,
                this.feet[1] + this.bodyHeight,
                this.feet[2] + this.radius,
            ),
        };
    }


    //reverja če igralec vtsane ALI SE ZALETI V STROP -- zelo podobno kot getBodyAABB le da je škatla take velikosti kot bi bilo telo če bi igralec stal...
    private canStandUp(): boolean {
    const standing: AABB = {
        min: vec3.fromValues(
            this.feet[0] - this.radius,
            this.feet[1] + 0.01,               // +0.01 .. malo dvignemo da se ne prekrivamos  tlemi-- zanima nas samo če je nad nami kaj
            this.feet[2] - this.radius,
        ),
        max: vec3.fromValues(
            this.feet[0] + this.radius,
            this.feet[1] + this.standHeight,   // STOJEČA višina, ne trenutna
            this.feet[2] + this.radius,
        ),
    };
    for (const collider of this.colliders) {
        if (aabbIntersection(standing, getAABB(collider))) {
            return false;   // nad nami je ovira
        }
    }
    return true;
}




}