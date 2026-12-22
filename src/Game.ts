import { quat, vec3 } from "gl-matrix";
import { Transform } from "./components/Transform.ts";
import type { Entity } from "./Entity.ts";
import type { FirstPersonController } from "./FirstPersonController.ts";
import { aabbIntersection, getAABB } from "./Collision.ts";
// Jail by Poly by Google [CC-BY] (https://creativecommons.org/licenses/by/3.0/) via Poly Pizza (https://poly.pizza/m/bF8mr05ofaY) //

/**
 * Logika igre: interakcije igralca s predmeti (žlica, kasneje ključ, vrata ...).
 * main.ts skrbi le za nalaganje scene in zanko, vse "pravila igre" so tukaj.
 */
const guardPath = [
    vec3.fromValues( 7.88, 0.8,  3.55),   // 0
    vec3.fromValues( 7.88, 0.8, 19.05),   // 1
    vec3.fromValues(-7.62, 0.8, 19.05),   // 2
    vec3.fromValues(-7.62, 0.8,  3.55),   // 3
];

export class Game {
    private controller: FirstPersonController;
    private camera: Entity;
    private spoon: Entity;
    private note: Entity;   //Game si mora zapomniti listek (da ve, kje je)
    private noteText: HTMLElement;  //in HTML element z besedilom (da ga lahko pokaže ali skrije)
    

    spoonPickup = false;   // ali igralec drži žlico
    noteRead = false;           // ali je igralec že prebral listek
    private spoonPosition: vec3; // kje je žlica, ko postane vidna (pod umivalnikom)

    pickupDistance = 0.9;  // največja vodoravna razdalja za pobiranje predmetov
    pickupAngle = 0.6;     // kako natančno moramo gledati proti predmetu (kosinus kota)
    readDistance = 0.9;  //kako delč lsitka mroamo biti da ga preberemo

    //za luknjo
    private hole: Entity
    private holePlug: Entity    
    digProgress = 0
    dug= false      //če je že skopan
    digTime =4;     //kolk dolgo naj koplje

    // za kljuc 
    private key: Entity
    keyPickup = false //ce je ze al ni pobrau ključ

    //policaji
    private guards: Entity[]
    private guardTarget = [0, 2]   // proti kateremu vogalu gre kdo
    guardSpeed = 3                 // metrov na sekundo
    caught = false                // kdr se ga dotaknemo

    //vrata 
    private cellDoor : Entity
    cellOpen = false
    private doorModel: Entity  // to so rešetke.. iz blenderja model...
    private doorStart: vec3  //kje so ko so zaprta
    doorSlide = 0 //0 je zaprta..

    //konec igre
    private end:Entity;
    won = false;

    //promt za konec igre
    private endEl:HTMLElement;
    //promt za papir
    private promptEl: HTMLElement;
    //promt za objective
    private objectiveEl: HTMLElement;


    constructor(controller: FirstPersonController, camera: Entity, spoon: Entity , note: Entity, hole: Entity, holePlug: Entity, key:Entity, guard1:Entity, guard2:Entity, cellDoor:Entity, doorModel: Entity, end: Entity) {
        this.controller = controller;
        this.camera = camera;
        this.spoon = spoon;
        this.note = note; //še sem raimo dodat note
        this.hole = hole;
        this.holePlug = holePlug
        this.key = key
        this.guards = [guard1, guard2]
        this.cellDoor = cellDoor
        this.doorModel = doorModel
        this.doorStart = vec3.clone(doorModel.getComponent(Transform)!.location)   // zapomnimo si, kje so vrata, ko so zaprta
        this.end = end
        

        const noteText = document.getElementById("noteText");       //pišče element v htmlju z id="noteText".. da če je kej anorbe nam sporoči error...
        if (!noteText) {                // (bi delalo tudi brez)
            throw Error("Element #noteText ne obstaja v index.html!");
        }
        this.noteText = noteText;

        const promptEl = document.getElementById("prompt");
        if (!promptEl) {
            throw Error("Element #prompt ne obstaja v index.html!");
        }
        this.promptEl = promptEl;

        const objectiveEl = document.getElementById("objective");
        if (!objectiveEl) {
            throw Error("Element #objective ne obstaja v index.html!");
        }
        this.objectiveEl = objectiveEl;

        
        const endEl = document.getElementById("end-screen");
        if (!endEl) {
            throw Error("Element #end-screen ne obstaja v index.html!");
        }
        this.endEl = endEl;
        this.endEl.addEventListener("click", () => location.reload());


        const spoonTransform = this.spoon.getComponent(Transform)!
        this.spoonPosition= vec3.clone(spoonTransform.location);   // zapomnimo si pravo mesto kejr je
        const hidden = vec3.clone(this.spoonPosition); //narifmo novo lokacijo
        hidden[1] = hidden[1] - 100   // os y kaže navzgor -> 100 enot pod tla
        spoonTransform.location = hidden;            // dodelimo prek setterja, da se matrika posodobi  
        //                                              -- v class Trasnform je setter ki se izvede ko DODELIŠ vrednsot.. 

        /**SKRIVANJE ŽLICE
            Vzamemo Transform žlice, ki ima location pod umivalnikom (nastavljeno v main.ts).
            To mesto si zapomnimo v spoonPosition KLONIRAMO lone, da dobimo kopijo, ki se ne bo spreminjala skupaj z žlico.
            nardimo še eno kopijo (hidden) in ji zmanjšamo y za 100, da gre globoko v tla
            To dodelimo žlici z =. Setter označi, da je treba matriko ponovno izračunati, zato se žlica res premakne. (to)  */
        }

    // tukaj se koda zažene vsak frame (dt = čas od prejšnjega frama)  
    update(dt: number) {
              //--- ce si zmagu se koda ne izvaja
        if (this.won) return;
        //----

        let prompt: string | null = null;   // : ta sličica še nima poziva

        // -- EXHAUSTED PROMPT -----
        if (!prompt && this.controller.exhausted) { 
            prompt = "Izčrpan si ...";
        }

        if (!this.dug && this.noteRead && !this.spoonPickup && this.isLookingAt(this.spoon, this.pickupDistance)) {
            prompt = "[E] Poberi";
        }
        // --- POBIRANJE ŽLICE (tipka E) --- //
        if (this.controller.wasPressed("KeyE") && !this.dug && this.noteRead && !this.spoonPickup && this.isLookingAt(this.spoon, this.pickupDistance)) {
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
        //ko preberem prvič lsitek (ko je noteRead še fals) pokažem žlico..
            if (nearNote && !this.noteRead) {
                this.noteRead = true;
                this.spoon.getComponent(Transform)!.location = vec3.clone(this.spoonPosition);
            }
        
    // NAPIS ZA KOPANJE ---
        if (this.spoonPickup && !this.dug && this.isLookingAt(this.hole, 0.25)) {  //more držat žlico, še ne sme bit skopano in more gledat v lukno
            prompt = "[drži E] Koplji";
        } else if (this.spoonPickup && !this.dug) {
            prompt = "Mogoče lahko s tem kaj izkopljem ..."; //če nismo blizu razpoke




            
}
        // ----- KOPANJE: če imaš žlico, Drži E in morš gledat v razpoko---- 
        if( this.spoonPickup && !this.dug && this.controller.keys.has("KeyE") && this.isLookingAt(this.hole, 0.25)){ //E DRŽIŠ
            this.digProgress += dt / this.digTime  //vsak frame mal anprejduemo

            if (this.digProgress >= 1){
                this.digProgress =1
                this.dug = true
                //zamašek zdej odstranimo iz ovir-- da gremo lahko skozi luknjo
                this.controller.colliders = this.controller.colliders.filter((c) => c !== this.holePlug);  // //to delue kot.. obdrži vsako oviro c ki ni holePlug
                console.log("Rov skopan!");

                this.spoonPickup  = false
                const spoonTransform = this.spoon.getComponent(Transform)!
                const spoonHidden = vec3.clone(spoonTransform.location)
                spoonHidden[1] -= 100                     // 100 enot pod tla
                spoonTransform.location = spoonHidden                  
            }
                // luknja raste: od 10 % (razpoka) do 100 % (cela odprtina)
            const size = 0.1 + 0.9 * this.digProgress;      //ko je progress 0 je size =0.1
            this.hole.getComponent(Transform)!.scale = vec3.fromValues(0.4 * size, 0.5 * size, 0.005);
    }


      // NAPIS ZA KLJUČ 
    if (!this.keyPickup && this.isLookingAt(this.key, this.pickupDistance)) {
        prompt = "[E] Poberi ključ";
    }
    // --- POBIRANJE KLJUČA (tipka E) ---
    if (this.controller.wasPressed("KeyE") && !this.keyPickup && this.isLookingAt(this.key, this.pickupDistance)) {
        this.keyPickup = true
        //console.log("Key picked up!")
    }
    // -- KLJUČ V ROKI --
    if (this.keyPickup) { //v roki
        this.holdInHand(this.key)
    }
    // ----- NAPIS CELL DOOR -----
    if (this.keyPickup && this.isLookingAt(this.cellDoor, this.pickupDistance) && !this.cellOpen){
        prompt = "[E] odpri";
    }

    


    // --- POZIV: enkrat zapišemo v HTML ---        
        if (prompt) {                       // če kdo nastavi besedilo ga pokaži, če ne pa skriji
            this.promptEl.textContent = prompt;
            this.promptEl.style.display = "block";
        } else {
            this.promptEl.style.display = "none";
        }

    // --- policaji premikanje ---
    for (let i = 0; i < this.guards.length; i++) {
        const t = this.guards[i].getComponent(Transform)!;
        const target = guardPath[this.guardTarget[i]];                      // vogal, kamor gre
        const toTarget = vec3.sub(vec3.create(), target, t.location);       // puščica do vogala
        const step = this.guardSpeed * dt;                                  // kako daleč pride v tej sličici

        if (vec3.length(toTarget) <= step) {        // prišel je do vogala
            t.location = vec3.clone(target);
            this.guardTarget[i] = (this.guardTarget[i] + 1) % 4;            // naslednji vogal, po 3 spet 0
        } else {
            vec3.normalize(toTarget, toTarget);
            t.location = vec3.scaleAndAdd(vec3.create(), t.location, toTarget, step);   // korak naprej
        }
    }

    // --- ko se tknes policaju -> konec igre ---
    if (!this.caught) { //ce te niso se dobili 
        const player = this.controller.getBodyAABB()
        for (const guard of this.guards) {
            if (aabbIntersection(player, getAABB(guard))) {
                this.caught = true
                location.reload()          // ponovno naloži igro = vse od začetka
            }
        }

            // --- ko se tknes enda -> zmagu igro ---
    if (!this.won) { //ce nisi se zmagu 
        const player = this.controller.getBodyAABB()

        if (aabbIntersection(player, getAABB(this.end))) {
            this.won = true;
            this.endEl.style.display = "flex" ;        // zmagu igro screen pokaze
            this.promptEl.style.display = "none" ;      //odmakne se display of promtu
            this.objectiveEl.style.display = "none" ;       //gre proc display of objetives
            document.exitPointerLock();   //miska ni vec lockana in
        }

    }
    }

    // ---- ODPIRANJE VRAT 
    if (this.keyPickup && this.isLookingAt(this.cellDoor, this.pickupDistance) && !this.cellOpen && this.controller.wasPressed("KeyE")){
        this.cellOpen = true;
        this.controller.colliders = this.controller.colliders.filter((c) => c !== this.cellDoor);  // isto ku za holeplug
        console.log("odprta vrata");

        this.keyPickup  = false
        const keyTransform = this.key.getComponent(Transform)!

        const keyHidden = vec3.clone(keyTransform.location)
        keyHidden[1] -= 100                     // 100 enot pod tla
        keyTransform.location = keyHidden   
    }
    // ---- DRSENJE VRAT: ko so odklenjena, se v 1.5 s odpeljejo vstran
    if (this.cellOpen && this.doorSlide < 1) {
        this.doorSlide += dt / 1.5          // vsak frame malo naprej
        if (this.doorSlide > 1) this.doorSlide = 1

        const position = vec3.clone(this.doorStart)     // začnemo pri zaprtih vratih
        position[0] += 19 * this.doorSlide             // in jih premaknemo po osi x
        this.doorModel.getComponent(Transform)!.location = position   // prek setterja!
    }

    
    
}


        


    /** ZA ŽLICO   + ZDAJ ZA NOTE + za KEY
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
