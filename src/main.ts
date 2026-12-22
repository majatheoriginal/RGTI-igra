import { quat, vec3, vec4 } from "gl-matrix";
import { RenderState } from "./RenderState.ts";
import { updateBuffers , _writeMaterialBuffer} from "./systems/BufferUpdateSystem.ts";
import { prepareRendering } from "./systems/PrepareRenderSystem.ts";
import { render as renderScene } from "./systems/RenderSystem.ts";
import { computeTransforms } from "./systems/TransformSystem.ts";
import { createBuffers } from "./systems/BufferInitSystem.ts";
import { animate, playAnimation } from "./systems/AnimationSystem.ts";
import { GLTFParser } from "./parsers/GLTFParser.ts";
import { Camera } from "./components/Camera.ts";
import { Collider } from "./components/Collider.ts";
import { Light, LightType } from "./components/Light.ts";
import { Mesh } from "./components/Mesh.ts";
import { Transform, TransformType } from "./components/Transform.ts";
import { Entity } from "./Entity.ts";
import { FirstPersonController } from "./FirstPersonController.ts";
import { createPlane } from "./createPlane.ts";
import { Game } from "./Game.ts";
import { createBox, createCube, createTempTexture } from "./Utils.ts";
import { createCollider } from "./Collision.ts";
import { Primitive } from "./data/Primitive.ts";
import { BasicMaterial } from "./data/Material.ts";
import { computeSkins } from "./systems/SkinningSystem.ts";
import { KeyframeAnimations } from "./components/KeyframeAnimation.ts";

//Female Officer by J-Toastie [CC-BY] via Poly Pizza

// ---------------------------------------------------------------------------
// Inicializacija WebGPU
// ---------------------------------------------------------------------------

if (!navigator.gpu) {
    throw Error("WebGPU not supported in this browser!");
}
const gpuAdapter = await navigator.gpu.requestAdapter();
if (!gpuAdapter) {
    throw Error("Could not get WebGPU adapter!");
}
const gpuDevice = await gpuAdapter.requestDevice();
gpuDevice.addEventListener('uncapturederror', (e) => console.error(e.error.message));
gpuDevice.lost.then((v) => {
    console.error(`GPU device lost: ${v.message} (${v.reason})`);
});

const canvas = document.querySelector('canvas');
if (!canvas) {
    throw Error("Could not find a canvas!");
}
const renderState = new RenderState(gpuDevice, canvas);


// ---------------------------------------------------------------------------
// Scena: zaporniška celica
// ---------------------------------------------------------------------------

const gltfParser = new GLTFParser();
const gltfContent = await fetch("data/Prison_cell2.gltf").then((r) => r.text());
gltfParser.setJson(gltfContent, 'data/');
const scene = await gltfParser.parseScene(0);    
if (!scene) {
    throw Error("Could not get GLTF scene!");
}

// Model je ogromen in daleč od izhodišča, zato ga premaknemo v izhodišče in pomanjšamo.
// Če spremenite ROOM_SCALE, se ovire (spodaj) samodejno prilagodijo.
const ROOM_SCALE = 0.06;
const room = scene.getEntityByName("Box001");                   //"nodes": [ "name": "Box001",.. to je v datoteki od modela napisano
if (!room) {
    throw Error("Could not find the room entity (Box001)!");
   
}
const roomTransform = room.getComponent(Transform)!;
roomTransform.location = vec3.fromValues(0, 0, 0);
roomTransform.scale = vec3.fromValues(ROOM_SCALE, ROOM_SCALE, ROOM_SCALE); //zmanjsamo na 6 procentu velikost 
// Model ima zadnjo steno DVAKRAT: notranjo  in zunanjo (z ≈ -0.94). Zunanja bi presekala rov, zato jo odstranimo iz mreže.
function isOuterBackWall(primitive: Primitive): boolean {   //gre ćez vsa ogjišča.. 
    // oglišča so zapisana po 11 števil: x, y, z, ... -> z je na mestu i + 2
    for (let i = 0; i < primitive.vertices.length; i += 11) {
        const z = primitive.vertices[i + 2];
        if (Math.abs(z - (-15.6255)) > 0.01) {          //Zadnja stena stoji pokonci in je obrnjena proti nam, zato so vse njene točke enako daleč zadaj, torej imajo vse enako koordinato z (−15.6).
            return false;   // vsaj eno oglišče ni na zadnji ravnini -> to ni ta stena
        }
    }
    return true;            // vsa oglišča so na z = -15.6255 -> to je zunanja zadnja stena
}

const roomMesh = room.getComponent(Mesh)!;
for (const [materialType, primitives] of roomMesh.primitives) {
    // obdržimo vse dele razen zunanje zadnje stene
    const kept = primitives.filter((p) => !isOuterBackWall(p));
    roomMesh.primitives.set(materialType, kept);
}
// Mere sten smo izmerili v svetu pri ROOM_SCALE = 0.06.
// Faktor s jih prilagodi, če velikost celice kasneje spremenimo
// (pri 0.06 je s = 1, pri 0.12 bi bil s = 2 ...), tako da se ovire
// vedno ujemajo z izrisanim modelom in jih ni treba ponovno meriti.
const s = ROOM_SCALE / 0.06;   //TO JE TU ZATO, DA ČE KDAJ ŽELIVA SPREMENITI VELIKOST CELICE SE BOODO COLLIDERJI TUDI PRILAGODILI TEMU... spodadj se trenunto vedno množijo z 1 ker je 0.06 / 0.06=1


// ---------------------------------------------------------------------------
// Tla zunaj celice
// ---------------------------------------------------------------------------


const cellModel: Entity[] = [...scene.entities]; //kopija scene / celice

// Siva tekstura velikosti 1 slikovne točke (rdeča, zelena, modra, alfa; od 0 do 1).
const groundImage = await createTempTexture(vec4.fromValues(0.5, 0.5, 0.5, 1));     //TO JE SLIKA KI GRE NA TLA
//TEST ZA SLIKO ZA TLA...
/**const groundImage = await fetch("data/prison_floor.jpg")
    .then(response => response.blob())
    .then(blob => createImageBitmap(blob));
*/
// Ravnina 60 x 60, malo nad tlemi modela - iz te SLIKE
scene.addEntity(createPlane(60, groundImage, 1, 0.02));     //scene je seznam ntitet v igti.... torj dodajmo tla na seznam a jih rnderer najde in izriše


// --- ČE KLIKNEŠ P VIDIŠ POLOŽAJ KJE SI---
document.addEventListener("keydown", (event) => {
    if (event.code === "KeyP") {
        const m = playerCamera.getComponent(Transform)!.worldMatrix;
        console.log("x:", m[12].toFixed(2), "y:", m[13].toFixed(2), "z:", m[14].toFixed(2));
    }
});



// ---------------------------------------------------------------------------
// Listek na postelji
// ---------------------------------------------------------------------------

// barva papirja (svetlo rumenkasta
const noteImage = await fetch("data/note_image.png")
    .then(response => response.blob())
    .then(blob => createImageBitmap(blob));
//const noteImage = await createTempTexture(vec4.fromValues(0.95, 0.92, 0.8, 1));
// kvadraten listek 0.1 x 0.1 (velikost je neodvisna od celice, zato brez s)
const note = createPlane(0.10, noteImage, 1, 0);
note.name = "Note"; //crate plane ime nastavi a grond da je logicno damo Note
const noteTransform = note.getComponent(Transform)!; //get component iz entitete
// položaj na postelji, izmerjen pri ROOM_SCALE = 0.06 -> pomnožimo s s;
noteTransform.location = vec3.fromValues(-1.3 * s, 0.65 * s + 0.01, 0.62 * s);
scene.addEntity(note);


// ---------------------------------------------------------------------------
// Žlica
// ---------------------------------------------------------------------------

// naloži model žlice 
const spoonParser = new GLTFParser();
spoonParser.setJson(await fetch("data/spoon.gltf").then((r) => r.text()), "data/");
const spoonScene = await spoonParser.parseScene(0);
if (!spoonScene) throw Error("Could not load the spoon!");
for (const e of spoonScene.entities) {
    scene.addEntity(e);
}
const spoon = spoonScene.entities.find((e) => e.parent === null)!;
const spoonTransform = spoon.getComponent(Transform)!;
spoonTransform.location = vec3.fromValues(1.85 * s, 0.25 * s, 0.55 * s);  // pod umivalnikom -- spet uporabimo ta s za položaj.. Primer: ROOM_SCALE = 0.12 ---> s = 2      umivalnik je zdaj na x = 3.7, žlica pa tudi: 1.85 × 2 = 
spoonTransform.scale = vec3.fromValues(0.1, 0.1, 0.1);   // velikost


// ---------------------------------------------------------------------------
// Ovire (nevidne škatle za zaznavanje trkov)
// ---------------------------------------------------------------------------

//teksture
const stoneImage = await fetch("data/textures/soil.jpg")
    .then(response => response.blob())
    .then(blob => createImageBitmap(blob));

const dirtNormalImage = await fetch("data/textures/soil_normal.jpg")
.then(response => response.blob())
.then(blob => createImageBitmap(blob));

const coridorTexture = await createTempTexture(vec4.fromValues(0.55, 0.55, 0.55, 1));   // nevtralno siva (r = g = b)

//vidna sten Z OVIRO... podana z najmanjšim in anjvečjim ogliščem tako kto cellBox..  -- zelo podobno kot cellBox le da ta stena mora bibiti vidna

// VIDNA stena z oviro: enako kot cellBox, le da dobi še mrežo (Mesh), zato jo vidimo.
// Tu NI množenja s s, ker rov in soba nista del modela celice.
// TEXTURE :  Ce noces da je stoneimage uporabis drug texture
function wall(name: string, minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number, texture: ImageBitmap = stoneImage) {
    const center = vec3.fromValues((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);     // sredina med robovoma
    const halfSize = vec3.fromValues((maxX - minX) / 2, (maxY - minY) / 2, (maxZ - minZ) / 2);   // polovica širine

    const entity = createCollider(name, center, halfSize);      // nevidna ovira (kot pri cellBox)
    const box = createBox(texture, 2);    // 1. naredimo celo kamnito kocko (entiteto)
    const mesh = box.getComponent(Mesh)!;    // 2. iz nje vzamemo SAMO komponento Mesh
    //kadar dela z zemljo.. torej s temi stenami v rovu.. tkrt dodaj še sliko grbin (hodnik je nima, zato if)
    if (texture === stoneImage) {
    const material = mesh.getPrimitivesByMaterial(BasicMaterial)![0].material as BasicMaterial;  //pridemo do materiala te škatle
    material.normalTexture = dirtNormalImage;  //in vanj vpišemo sliko grbin
}
    entity.addComponent(mesh);               /// oviri dodamo mrežo -> postane vidna 

    scene!.addEntity(entity);
    return entity;
}



// Škatla podana z najmanjšim in največjim ogliščem (v merah pri ROOM_SCALE = 0.06).
function cellBox(name: string, minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number) {
    const center = vec3.fromValues((minX + maxX) / 2 * s, (minY + maxY) / 2 * s, (minZ + maxZ) / 2 * s);    //sredina med robovoma. npr če je minX=2 in maxX=4.. je to 4+2 /2 = 3
    const halfSize = vec3.fromValues((maxX - minX) / 2 * s, (maxY - minY) / 2 * s, (maxZ - minZ) / 2 * s);      //polovica širine.. npr.  4-2  /2   =1. sega 1 levo in 1 desno.. od 2 do 4 ..

    const collider = createCollider(name, center, halfSize);    //to dodamo zaradi luknje v steni...
    scene!.addEntity(collider);
    return collider;     // vrnemo oviro, da si jo lahko zapomnimo (npr. zamašek)

}

//TO SO OVIREE       //min:  x     y    z    max:  x   y   z         -nevidne škatle<""
cellBox("CellFloor",   -2.10, 0.00, -0.20,    2.36, 0.20, 2.30);
cellBox("CellCeiling", -2.10, 2.87, -0.20,    2.36, 3.20, 2.30);
//cellBox("WallBack",    -2.10, 0.00, -0.30,    2.36, 3.07, 0.02);  //To mormo razdelit na 4 colliderje da mamo luknjo za rov...
cellBox("WallBackLeft",   -2.10, 0.00, -0.30,     0.50, 3.07, 0.02);   // levo od luknje
cellBox("WallBackRight",   1.30, 0.00, -0.30,     2.36, 3.07, 0.02);   // desno od luknje
cellBox("WallBackTop",     0.50, 1.20, -0.30,     1.30, 3.07, 0.02);   // nad luknjo
const holePlug = cellBox("HolePlug", 0.50, 0.20, -0.30, 1.30, 1.20, 0.02);   // zamašek (odstranimo po kopanju)
cellBox("WallLeft",    -2.40, 0.00, -0.30,   -1.90, 3.07, 2.30);
cellBox("WallRight",    2.16, 0.00, -0.30,    2.60, 3.07, 2.30);

// celica //ce hocs, testirat rn da se zaletis v policaja resetira zakomentiras tole 
cellBox("BarsLeft",          -2.10, 0.00, 1.96,    -1.95, 3.07, 2.30);   // ozek kos levo od vrat
const cellDoor = cellBox("CellDoor", -1.95, 0.00, 1.96,    -0.80, 3.07, 2.30);   // vrata (odstranimo s ključem)
//cellBox("BarsRight",         -0.80, 0.00, 1.96,     2.36, 3.07, 2.30);   // ostale rešetke

cellBox("Bed",         -1.90, 0.20,  0.02,    0.13, 0.64, 1.09);   // nanjo lahko skočimo
cellBox("Sink",         1.74, 0.57,  0.30,    2.19, 1.06, 0.93);
//će je potrebno se tuki s to pomožno funkcijo dodajo nove ovire... 
//cellBox("TestStrop", 0.3, 1.2, 1.0,   1.3, 1.4, 1.8);   // ZAČASNO: nizek strop sredi celice
//wall("TestKocka", 0.3, 0.2, 1.0,   0.8, 0.7, 1.5); 

// ---------------------------------
// Hodnik 
//
const CELL_WIDTH = 6;        // prostor za eno celico (celica + zid levo in desno od nje)
const CELL_MID = 0.13;       // sredina naše celice po osi x
const CELL_FRONT = 2.3;      // z rešetk naše celice = tu se začne hodnik
const CORRIDOR_WIDTH = 2.5;

// zunanji rob hodnika: vsaka stranica je dolga 3 celice (18 x 18)
const ringMinX = CELL_MID - 1.5 * CELL_WIDTH;
const ringMaxX = CELL_MID + 1.5 * CELL_WIDTH;
const ringMinZ = CELL_FRONT;
const ringMaxZ = CELL_FRONT + 3 * CELL_WIDTH;

const ceilingTexture = await createTempTexture(vec4.fromValues(0.35, 0.35, 0.38, 1));
const centerTexture = await createTempTexture(vec4.fromValues(0.55, 0.55, 0.52, 1));   // siv beton namesto zelenkaste

cellBox("CorridorFloor", ringMinX, 0.0,  ringMinZ,    ringMaxX, 0.2,  ringMaxZ);
wall("CorridorCeiling", ringMinX, 3.07, ringMinZ,    ringMaxX, 3.27, ringMaxZ, ceilingTexture);
// zid na sredini kvadrata, okoli njega hodimo
wall("CorridorCenter",
    ringMinX + CORRIDOR_WIDTH, 0.0,  ringMinZ + CORRIDOR_WIDTH,
    ringMaxX - CORRIDOR_WIDTH, 3.07, ringMaxZ - CORRIDOR_WIDTH, centerTexture);
// zid z izhodom (nasproti naše celice)
wall("ExitWall", CELL_MID - CELL_WIDTH / 2, 0.0, ringMaxZ,    CELL_MID + CELL_WIDTH / 2, 3.07, ringMaxZ + 0.2, coridorTexture);

// resetke 
function addCellSides(cell: Entity | null) {
    wall("CellSide", CELL_MID - CELL_WIDTH / 2, 0.0, 1.96,    -2.08, 3.07, 2.32, coridorTexture).parent = cell;
    wall("CellSide", 2.34, 0.0, 1.96,    CELL_MID + CELL_WIDTH / 2, 3.07, 2.32, coridorTexture).parent = cell;
    wall("CellTop", CELL_MID - CELL_WIDTH / 2, 3.071, 2.10,    CELL_MID + CELL_WIDTH / 2, 3.27, 2.32, ceilingTexture).parent = cell;
}

addCellSides(null);

// dodajanje celic
// Kopija naše celice. x, z = sredina rešetk, angle = zasuk, open = ali so vrata odprta
function addCell(x: number, z: number, angle: number, open: boolean) {
    // 1. STARŠ: premaknemo in zasukamo samo njega, vse ostalo mu sledi
    const rotation = quat.setAxisAngle(quat.create(), [0, 1, 0], angle);
    const front = vec3.transformQuat(vec3.create(), vec3.fromValues(CELL_MID, 0, CELL_FRONT), rotation);
    const cell = new Entity();
    cell.name = "Cell";
    const cellTransform = new Transform(TransformType.Free);
    cellTransform.location = vec3.fromValues(x - front[0], 0, z - front[2]);
    cellTransform.rotation = rotation;
    cell.addComponent(cellTransform);
    scene!.addEntity(cell);

    // 2. KOPIJE: Mesh je isti, nov je samo Transform
    const copies = new Map<Entity, Entity>();   // original -> kopija
    for (const original of cellModel) {
        const copy = new Entity();
        copy.name = "Copy_" + original.name;

        const mesh = original.getComponent(Mesh);
        if (mesh) copy.addComponent(mesh);

        const t = original.getComponent(Transform);
        if (t) {
            const copyTransform = new Transform(TransformType.Free);
            const location = vec3.clone(t.location);
            if (open && original.name === "Door") location[0] += 19;   // odprta vrata
            copyTransform.location = location;
            copyTransform.rotation = quat.clone(t.rotation);
            copyTransform.scale = vec3.clone(t.scale);
            copy.addComponent(copyTransform);
        }
        scene!.addEntity(copy);
        copies.set(original, copy);
    }
    for (const [original, copy] of copies) {
        copy.parent = (original.parent && copies.get(original.parent)) || cell;
    }

    // 3. ZID IN OVIRE
    addCellSides(cell);
    cellBox("CopyBars", -2.10, 0.00, 1.96,    2.36, 3.07, 2.30).parent = cell;   // ovira čez rešetke
}

addCell(CELL_MID + CELL_WIDTH, ringMinZ, 0, false);
addCell(CELL_MID - CELL_WIDTH, ringMinZ, 0, false);      // na drugi strani naše celice

// stranska hodnika: po 3 celice
for (let i = 0; i < 3; i++) {
    const z = ringMinZ + (i + 0.5) * CELL_WIDTH;
    addCell(ringMaxX, z, -Math.PI / 2, false);
    addCell(ringMinX, z,  Math.PI / 2, false);
}

// ob izhodu: celica na vsaki strani
addCell(CELL_MID + CELL_WIDTH, ringMaxZ, Math.PI, false);
addCell(CELL_MID - CELL_WIDTH, ringMaxZ, Math.PI, false);

// --------------------------------------------------------------------------
// Rov (za zadnjo steno celice)
//                
wall("TunnelFloor",      0.3, 0.0, -4.0,          1.5, 0.2,  0.02);   // tla
wall("TunnelLeft",       0.3, 0.2, -4.0,          0.5, 1.2,  0.02);   // leva stena
wall("TunnelRight",      1.3, 0.2, -4.0,          1.5, 1.2,  0.02);   // desna stena
wall("TunnelCeiling", 0.3, 1.2, -4.0, 1.5, 1.4, 0.0);  // strop
wall("TunnelEnd",        0.3, 0.2, -4.2,          1.5, 1.2, -4.00);   // ZAČASNO: konec rova



const SHOW_COLLIDERS = false;
if (SHOW_COLLIDERS) {
    const debugMesh = (await createCube()).getComponent(Mesh)!;
    for (const collider of scene.getEntitiesByComponent(Collider)) {
        collider.addComponent(debugMesh);
    }
}

// --------------------------------
// RAZPOKA
// ----------------------
const blackImage = await createTempTexture(vec4.fromValues(0.02, 0.02, 0.02, 1))    //nastavimo texture oz color
const hole = createBox(blackImage, 1)   //klicemo utils createboxkot prej in damo texture in da delamo 1 box
hole.name = "Hole"  //nastavimo ime utils
const holeTransform = hole.getComponent(Transform)! //klicemo entuto transforma objekta
holeTransform.location = vec3.fromValues(0.9, 0.7, 0.03)  //sredina odprtine.. pred steno, nastavimo entiteto
holeTransform.scale = vec3.fromValues(0.04, 0.05, 0.005)  //zlo majhna na začetku
//scene.addEntity(hole) TO JE ZDJ STARA LUKNA

// --------------------------------
// KLJUČ
// ----------------------------

const keyParser = new GLTFParser();
const keyData = await fetch("data/key.glb").then((r) => r.arrayBuffer()); //ker glb je binaren arrayuffer namesto read
await keyParser.setBinary(new Uint8Array(keyData));
const keyScene = await keyParser.parseScene(0); 
if (!keyScene) {
    throw Error("Could not get GLTF scene!");
}
const key = new Entity();
key.name = "Key"
const keyTransform = new Transform(TransformType.Free);
keyTransform.location = vec3.fromValues(0.9, 0.22, -3.5)   // v rovu
keyTransform.rotation = quat.fromEuler(quat.create(), 90, 0, 0)   // zasuk, da lezi
keyTransform.scale = vec3.fromValues(0.2, 0.2, 0.2)   
key.addComponent(keyTransform);              // ~12 × 4 × 6 cm
scene.addEntity(key)


for (const part of keyScene.entities) {
    if (part.parent === null) part.parent = key; 
    scene.addEntity(part);
}

// --------------------------------
// Dva policaja 
// ----------------------------
const guardImage = await createTempTexture(vec4.fromValues(0.1, 0.2, 0.7, 1))   // modra

const guard1 = createBox(guardImage, 1)
guard1.name = "Guard1"
guard1.getComponent(Transform)!.location = vec3.fromValues(0, 0.8, 3.55)    // pred našo celico
guard1.getComponent(Transform)!.scale = vec3.fromValues(0.25, 0.8, 0.25)     // 0.5 × 1.6 × 0.5
scene.addEntity(guard1)
const guard1Parser = new GLTFParser();
const guard1Data = await fetch("data/officer.glb").then((r) => r.arrayBuffer()); //ker glb je binaren arrayuffer namesto read
await guard1Parser.setBinary(new Uint8Array(guard1Data));
const guard1Scene = await guard1Parser.parseScene(0); 
if (!guard1Scene) {throw Error("Could not get GLTF scene!"); }
const guard1Model = new Entity();
guard1Model.name = "Guard1Model"
const guard1ModelTransform = new Transform(TransformType.Free);
guard1ModelTransform.location = vec3.fromValues(0, 0.02, 3.55)   // pred našo celico, na tleh
guard1ModelTransform.scale = vec3.fromValues(0.8, 0.8, 0.8)            // velikost
guard1Model.addComponent(guard1ModelTransform);
scene.addEntity(guard1Model)
for (const part of guard1Scene.entities) { if (part.parent === null) part.parent = guard1Model;   // deli brez starša gredo pod mode
        scene.addEntity(part);}
guard1.removeComponent(Mesh) //rabimo za coliderje


//-----

const guard2 = createBox(guardImage, 1)
guard2.name = "Guard2"
guard2.getComponent(Transform)!.location = vec3.fromValues(0, 0.8, 19.05)   // pri izhodu
guard2.getComponent(Transform)!.scale = vec3.fromValues(0.25, 0.8, 0.25)
scene.addEntity(guard2)

const guard2Parser = new GLTFParser();
const guard2Data = await fetch("data/officer.glb").then((r) => r.arrayBuffer()); //ker glb je binaren arrayuffer namesto read
await guard2Parser.setBinary(new Uint8Array(guard2Data));
const guard2Scene = await guard2Parser.parseScene(0); 
if (!guard2Scene) {
    throw Error("Could not get GLTF scene!");
}
const guard2Model = new Entity();
guard2Model.name = "Guard2Model"
const guard2ModelTransform = new Transform(TransformType.Free);
guard2ModelTransform.location = vec3.fromValues(0, 0.02, 19.05)   // pri izhodu, na tleh
guard2ModelTransform.scale = vec3.fromValues(0.8, 0.8, 0.8)             // enako kot pri prvem
guard2Model.addComponent(guard2ModelTransform);
scene.addEntity(guard2Model)
guard2.removeComponent(Mesh) //rabimo za coliderje

for (const part of guard2Scene.entities) {
    if (part.parent === null) part.parent = guard2Model;   // deli brez starša gredo pod model
    scene.addEntity(part);
}
playAnimation(scene, guard1Model, "Armature|Walk");
playAnimation(scene, guard2Model, "Armature|Walk");


// --------------------------------
// KONEC 
// ----------------------------
const endImage = await createTempTexture(vec4.fromValues(1, 0.8, 0.2, 1))
const end = createBox(endImage, 1)
end.name = "Key"
const endTransform =  end.getComponent(Transform)!

endTransform.location = vec3.fromValues(CELL_MID, 1.2, ringMaxZ - 0.1)
endTransform.scale = vec3.fromValues(0.6, 1.2, 0.1)

scene.addEntity(end)

//  TEST ------ testiranje za konec - postavitev igralca na konec hodnika
/* 
controller.feet = vec3.fromValues(4.8, 0, 3.45)    // ZAČASNO: v hodniku, blizu izhoda
controller.yaw = -Math.PI / 2                     // ZAČASNO: gledaš proti izhodu 
*/



// ----------------------------------------------
// Luč
// --------------------------------------------

//v celici
const lamp = new Entity();
lamp.name = "Lamp";
const lampTransform = new Transform(TransformType.Free); //Komponenta za položaj. TransformType.Free je način iz ogrodja, ki pomeni, da položaj, rotacijo in razteg nastavljaš prosto, ročno.
lampTransform.location = vec3.fromValues(0.13 * s, 2.0 * s, 1.0 * s);   // pod stropom celice
lamp.addComponent(lampTransform);  //entiteti rpipnemo komponento
const lampLight = new Light(LightType.Point);       //komponenta luči -- TIPA TOČKASTA.. to je v writelightbuffer type tak ne gre... shader vedno vrača točkasto luč
lampLight.color = vec3.fromValues(0.2, 0.6, 0.3);   // barva 
lampLight.intensity = 1.5 * s * s;   // točkasta luč pada s kvadratom razdalje
lampLight.ambient = 0.6;  // najmanjša svetloba, ki jo dobi vsaka površina, tudi tista, ki je obrnjena stran od luči ali je zelo daleč
lampLight.animation = 4; //to dodamo da ve da luč utripa
lamp.addComponent(lampLight);
scene.addEntity(lamp);


// luč v tunelu
const tunnelLamp = new Entity();
tunnelLamp.name = "TunnelLamp";
const tunnelLampTransform = new Transform(TransformType.Free);
tunnelLampTransform.location = vec3.fromValues(0.9, 0.5, -3.6);
tunnelLamp.addComponent(tunnelLampTransform);
const tunnelLight = new Light(LightType.Point);     
tunnelLight.intensity = 1.2;                        // šibkejša od tiste v celici
tunnelLight.color = vec3.fromValues(1.0, 0.7, 0.4);tunnelLamp.addComponent(tunnelLight);
scene.addEntity(tunnelLamp);


// ----  luci na hodniku ------
const glowTexture = await createTempTexture(vec4.fromValues(0.85, 1.0, 0.92, 1));   // barva
const plate = createBox(glowTexture, 1);                        // škatla
const plateTransform = plate.getComponent(Transform)!;
plateTransform.location = vec3.fromValues(0.13, 2.83, 1.0);     // kje visi
plateTransform.scale = vec3.fromValues(0.6, 0.02, 0.15);        // polovica velikosti
scene.addEntity(plate);                                         // dodaj v sceno

const plateMaterial = plate.getComponent(Mesh)!.getPrimitivesByMaterial(BasicMaterial)![0].material as BasicMaterial;

plateMaterial.baseColor[0] = 3;      // 
plateMaterial.baseColor[1] = 3;
plateMaterial.baseColor[2] = 3;
plateMaterial.baseColor[3] = 4;      // utripa tko kt luč

// ----  luč na policaju ------
const policeLamp = new Entity();
policeLamp.name = "PoliceLamp";
const policeLampTransform = new Transform(TransformType.Free);
policeLampTransform.location = vec3.fromValues(0, 1.2, 2.9);   // začetni položaj: pri prvem policaju, v višini prsi
policeLamp.addComponent(policeLampTransform);
const policeLight = new Light(LightType.Spot);        // reflektor
policeLight.color = vec3.fromValues(0.9, 1.0, 0.95);  // skoraj bela
policeLight.intensity = 8;                            // moč
policeLight.outerConeAngle = 0.5;                     // širina snopa
policeLamp.addComponent(policeLight);
scene.addEntity(policeLamp);

// ----  luč na policaju 2 ------
const policeLamp2 = new Entity();
policeLamp2.name = "PoliceLamp2";
const policeLampTransform2 = new Transform(TransformType.Free); 
policeLampTransform2.location = vec3.fromValues(0, 1.2, 19.05);   // začetni položaj: pri prvem policaju, v višini prsi
policeLamp2.addComponent(policeLampTransform2);
const policeLight2 = new Light(LightType.Spot);        // reflektor
policeLight2.color = vec3.fromValues(0.9, 1.0, 0.95);  // skoraj bela
policeLight2.intensity = 8;                            // moč
policeLight2.outerConeAngle = 0.5;                     // širina snopa
policeLamp2.addComponent(policeLight2);
scene.addEntity(policeLamp2);


// -------------------------
// Luči na hodniku (vsaka posebej, enako kot luč v celici)
// -----------------
const corridorHalf = CORRIDOR_WIDTH / 2;                 // sredina širine hodnika (1.25)
const corridorMiddleZ = (ringMinZ + ringMaxZ) / 2;       // sredina stranskih stranic po z

// 1. luč pred našo celico
const corridorLamp1 = new Entity();
corridorLamp1.name = "CorridorLamp1";
const corridorLamp1Transform = new Transform(TransformType.Free);
corridorLamp1Transform.location = vec3.fromValues(CELL_MID, 2.6, ringMinZ + corridorHalf);   // pod stropom, na sredini hodnika
corridorLamp1.addComponent(corridorLamp1Transform);
const corridorLight1 = new Light(LightType.Point);       // točkasta luč, kot v celici
corridorLight1.color = vec3.fromValues(0.9, 1.0, 0.95);   // skoraj bela, rahlo hladna (enako za 2, 3, 4
corridorLight1.intensity = 2.2;                          // moč
corridorLamp1.addComponent(corridorLight1);
corridorLight1.animation = 5;   // 5 = alarm
scene.addEntity(corridorLamp1);

// 2. luč pri izhodu (nasprotna stranica)
const corridorLamp2 = new Entity();
corridorLamp2.name = "CorridorLamp2";
const corridorLamp2Transform = new Transform(TransformType.Free);
corridorLamp2Transform.location = vec3.fromValues(CELL_MID, 2.6, ringMaxZ - corridorHalf);
corridorLamp2.addComponent(corridorLamp2Transform);
const corridorLight2 = new Light(LightType.Point);
corridorLight2.color = vec3.fromValues(0.9, 1.0, 0.95);   
corridorLight2.intensity = 2.2;
corridorLight2.animation = 5;   // 5 = alarm
corridorLamp2.addComponent(corridorLight2);
scene.addEntity(corridorLamp2);


// 3. luč na levi stranici
const corridorLamp3 = new Entity();
corridorLamp3.name = "CorridorLamp3";
const corridorLamp3Transform = new Transform(TransformType.Free);
corridorLamp3Transform.location = vec3.fromValues(ringMaxX - corridorHalf, 2.6, corridorMiddleZ);
corridorLamp3.addComponent(corridorLamp3Transform);
const corridorLight3 = new Light(LightType.Point);
corridorLight3.color = vec3.fromValues(0.9, 1.0, 0.95);   // skoraj bela, rahlo hladna (enako za 2, 3, 4)
corridorLight3.intensity = 2.3;
corridorLight3.animation = 5;   // 5 = alarm
corridorLamp3.addComponent(corridorLight3);
scene.addEntity(corridorLamp3);

// 4. luč na desni stranici
const corridorLamp4 = new Entity();
corridorLamp4.name = "CorridorLamp4";
const corridorLamp4Transform = new Transform(TransformType.Free);
corridorLamp4Transform.location = vec3.fromValues(ringMinX + corridorHalf, 2.6, corridorMiddleZ);
corridorLamp4.addComponent(corridorLamp4Transform);
const corridorLight4 = new Light(LightType.Point);
corridorLight1.color = vec3.fromValues(0.9, 1.0, 0.95);   // skoraj bela, rahlo hladna (enako za 2, 3, 4)
corridorLight4.intensity = 2.2;
corridorLight4.animation = 5;   // 5 = alarm
corridorLamp4.addComponent(corridorLight4);
scene.addEntity(corridorLamp4);
// ---------------------------------------------------------------------------
// Plošče na stropu hodnika (samo videz svetilke, kot Majina plošča v celici)
// Vsaka visi točno nad svojo lučjo (isti x in z), le višje - tik pod stropom.
// ---------------------------------------------------------------------------

// 1. plošča nad lučjo pred našo celico
const corridorPlate1 = createBox(glowTexture, 1);                       // škatla s svetlo teksturo
const corridorPlate1Transform = corridorPlate1.getComponent(Transform)!;
corridorPlate1Transform.location = vec3.fromValues(CELL_MID, 3.04, ringMinZ + corridorHalf);   // isti x, z kot luč 1, tik pod stropom (3.07)
corridorPlate1Transform.scale = vec3.fromValues(0.6, 0.02, 0.15);       // polovica velikosti: dolga po x (hodnik teče po x)
scene.addEntity(corridorPlate1);
const corridorPlate1Material = corridorPlate1.getComponent(Mesh)!.getPrimitivesByMaterial(BasicMaterial)![0].material as BasicMaterial;
corridorPlate1Material.baseColor[3] = 5;                                // 3 = svetilka (žari, osvetlitev preskočimo)

// 2. plošča nad lučjo pri izhodu
const corridorPlate2 = createBox(glowTexture, 1);
const corridorPlate2Transform = corridorPlate2.getComponent(Transform)!;
corridorPlate2Transform.location = vec3.fromValues(CELL_MID, 3.04, ringMaxZ - corridorHalf);
corridorPlate2Transform.scale = vec3.fromValues(0.6, 0.02, 0.15);       // dolga po x
scene.addEntity(corridorPlate2);
const corridorPlate2Material = corridorPlate2.getComponent(Mesh)!.getPrimitivesByMaterial(BasicMaterial)![0].material as BasicMaterial;
corridorPlate2Material.baseColor[3] = 5;

// 3. plošča nad lučjo na levi stranici
const corridorPlate3 = createBox(glowTexture, 1);
const corridorPlate3Transform = corridorPlate3.getComponent(Transform)!;
corridorPlate3Transform.location = vec3.fromValues(ringMaxX - corridorHalf, 3.04, corridorMiddleZ);
corridorPlate3Transform.scale = vec3.fromValues(0.15, 0.02, 0.6);       // OBRNJENA: dolga po z, ker tu hodnik teče po z
scene.addEntity(corridorPlate3);
const corridorPlate3Material = corridorPlate3.getComponent(Mesh)!.getPrimitivesByMaterial(BasicMaterial)![0].material as BasicMaterial;
corridorPlate3Material.baseColor[3] = 5;

// 4. plošča nad lučjo na desni stranici
const corridorPlate4 = createBox(glowTexture, 1);
const corridorPlate4Transform = corridorPlate4.getComponent(Transform)!;
corridorPlate4Transform.location = vec3.fromValues(ringMinX + corridorHalf, 3.04, corridorMiddleZ);
corridorPlate4Transform.scale = vec3.fromValues(0.15, 0.02, 0.6);       // obrnjena: dolga po z
scene.addEntity(corridorPlate4);
const corridorPlate4Material = corridorPlate4.getComponent(Mesh)!.getPrimitivesByMaterial(BasicMaterial)![0].material as BasicMaterial;
corridorPlate4Material.baseColor[3] = 5;

// ---------------------------------------------------------------------------
// Kamera (prva oseba)
// ---------------------------------------------------------------------------

const playerCamera = new Entity();
playerCamera.name = "PlayerCamera";
const camTransform = new Transform(TransformType.Free);
playerCamera.addComponent(camTransform);
playerCamera.addComponent(new Camera(16 / 9, 1.0, 0.05, 200)); // aspect, fov, near, far
scene.addEntity(playerCamera);

// WASD + miška
const controller = new FirstPersonController(playerCamera, canvas);
controller.feet = vec3.fromValues(0.8 * s, 0.2 * s, 1.4 * s);   // stojimo na tleh celice
controller.colliders = scene.getEntitiesByComponent(Collider);
camTransform.location = controller.eye;  // da kamero na lokacijo oči od igralca
controller.yaw = Math.PI  //da na začetku gledamo proti rešetkam

// !! na hidnik re postavi
//controller.feet = vec3.fromValues(7.9, 0.2, 3.5);   // ZAČASNO za testiranje

controller.update(0) //rešetke za naslovom..

// -------------------------------------
// uporabniški vmesnik - HUD
// -----------------------
let started = false;

const titleScreen = document.getElementById("title-screen")!
const objectiveEl = document.getElementById("objective")!
//ob kliku na naslov hočemo da se miška zakleene.. da se začne igra
titleScreen.addEventListener("click", () => {
    canvas.requestPointerLock();
})
document.addEventListener("pointerlockchange", () => {  //pointerlockchange se sproži ob vsakem zaklepu in odklepu miške..
    if(document.pointerLockElement === canvas){ //pove ker element ma zaklenjeno miško .. in če je to vanca se je začela igra
        titleScreen.style.display = "none";     //skrje element
        started = true;
        objectiveEl.textContent = "Naloga : Pobegni iz celice";
        objectiveEl.style.display = "block";
    }
})


// -------------
//VRATA
// ----
const doorModel = scene.getEntityByName("Door")!;   // model vrat iz Blenderja (to vidimo), cellDoor pa je nevidna ovira



// ---------------------------------------------------------------------------
// Logika igre
// ---------------------------------------------------------------------------

const game = new Game(controller, playerCamera, spoon, note, hole, holePlug, key, guard1, guard2, cellDoor, doorModel, end);  // ko smo nardil spoon ali note dodamo sem.. in vse ostalo

// ZAČASNO (za testiranje alarma): tipka V odpre vrata celice brez ključa
document.addEventListener("keydown", (event) => {
    if (event.code === "KeyV") {
        game.cellOpen = true;                                                          // vrata odprta -> alarm se vklopi, vrata se odpeljejo
        controller.colliders = controller.colliders.filter((c) => c !== cellDoor);    // odstranimo oviro vrat, da lahko greš skozi
    }
});
// ---------------------------------------------------------------------------
// Medpomnilniki in cevovodi (vse entitete morajo obstajati že pred tem!)
// ---------------------------------------------------------------------------

// 16-bitne indekse pretvorimo v 32-bitne (WebGPU zahteva večkratnik 4 bajtov)
for (const entity of scene.getEntitiesByComponent(Mesh)) {
  const mesh = entity.getComponent(Mesh)!;
  for (const primitives of mesh.primitives.values()) {
    for (const p of primitives) {
      if (p.indices instanceof Uint16Array) {
        p.indices = new Uint32Array(p.indices);
      }
    }
  }
}
createBuffers(renderState, scene);
await prepareRendering(renderState, scene);
computeTransforms(scene);   // da imajo ovire pravilne matrike že v prvi sličici


// ---------------------------------------------------------------------------
// Sprememba velikosti okna
// ---------------------------------------------------------------------------

function resize() {
    if (!canvas) {
        return;
    }
    let width = canvas.clientWidth;
    let height = canvas.clientHeight;
    if (width === 0 || height === 0) {
        width = 1;
        height = 1;
    }

    const aspect = width / height;

    // posodobimo kamere
    for (const cameraEntity of scene!.getEntitiesByComponent(Camera)) {
        cameraEntity.getComponent(Camera)!.aspect = aspect;
    }
    // posodobimo teksture za upodabljanje
    renderState.updateRenderTextureSizes(width, height);
}

window.addEventListener('resize', (_) => resize());
resize();



// ---------------------------------------------------------------------------
// Posodabljanje in izris
// ---------------------------------------------------------------------------

let lastTime = performance.now();
let lastGuardX = 0;
let lastGuardZ = 3.55;      // z, kjer policaj začne

let lastGuardX2 = 0;
let lastGuardZ2 = 3.55

function update() {
    // čas od zadnje sličice v sekundah (omejimo ga, če je bil zavihek v ozadju)
    const time = performance.now();
    const dt = Math.min((time - lastTime) / 1000, 0.05);
    lastTime = time;
    


    if(started){
        controller.update(dt);     // gibanje igralca (WASD, skok, počep, trki)
        game.update(dt);  // interakcije (žlica ...)

        // luč sledi policaju
        const g = guard1.getComponent(Transform)!;   // policajea lokacija
        const g2 = guard2.getComponent(Transform)!;
        
        //moremo ugotovt kam se je premaknu iz prejnjega frejma x al z ?? zato anridmo nou vektor ku hrane "puscico smeri"
        const move = vec3.fromValues(
            g.location[0] - lastGuardX, // kje po x?? al minus al plus
            0, // ne rabimo y
            g.location[2] - lastGuardZ, //kje po y?? al minus al plus
        );

        const move2 = vec3.fromValues(
            g2.location[0] - lastGuardX2,// kje po x?? al minus al plus
            0, // ne rabimo y
            g2.location[2] - lastGuardZ2, //kje po y?? al minus al plus
        );

        vec3.normalize(move, move) //zanima do nas samo do 1
        vec3.normalize(move2, move2)

        guard1ModelTransform.location = vec3.fromValues(g.location[0], 0.02, g.location[2]); //sledi modelu
        guard2ModelTransform.location = vec3.fromValues(g2.location[0], 0.02, g2.location[2]);

        if (vec3.length(move) > 0) guard1ModelTransform.rotation = quat.setAxisAngle(quat.create(), [0, 1, 0], Math.atan2(move[0], move[2]));
        if (vec3.length(move2) > 0) guard2ModelTransform.rotation = quat.setAxisAngle(quat.create(), [0, 1, 0], Math.atan2(move2[0], move2[2]));

        lastGuardX = g.location[0] //damo vrednosti
        lastGuardZ = g.location[2]
        lastGuardX2 = g2.location[0] //damo vrednosti
        lastGuardZ2 = g2.location[2]

        policeLampTransform.location = vec3.fromValues( //nov vektor
            g.location[0] + move[0] * 0.3,          // x: isti kot policaj
            g.location[1] + 0.4,    // y: malo višje, v višini prsi
            g.location[2] + move[2] * 0.3,         
        );
        policeLight.direction = vec3.fromValues( 
            move[0],  //v katero smer x sveti
            -0.25, //malo porti tlom
            move[2],
        );

        policeLampTransform2.location = vec3.fromValues( //nov vektor
            g2.location[0] + move2[0] ,          // x: isti kot policaj
            g2.location[1] + 0.4,    // y: malo višje, v višini prsi
            g2.location[2] + move2[2] * 0.3,         
        );
        policeLight2.direction = vec3.fromValues( 
            move2[0],  //v katero smer x sveti
            -0.25, //malo porti tlom
            move2[2],
        );


    }
           
    animate(scene!, dt);       // animacije
    computeTransforms(scene!);
    computeSkins(scene!);

    controller.clearPressed(); // pozabimo enkratne pritiske tipk
}
// ---------------
// MEGLA
// ----------

// tipka F vklopi / izklopi meglo
let fogOn = true;
document.addEventListener("keydown", (event) => {
    if (event.code === "KeyF") fogOn = !fogOn;
});

// tipka L preklaplja med Lambertom BlinnPhongom 
let blinnPhongOn = true;
document.addEventListener("keydown", (event) => {
    if (event.code === "KeyL") {
        blinnPhongOn = !blinnPhongOn;     // obrne: true -> false, false -> true
    }
});

function render() {
    let fog = 0;
    if (fogOn) {
        fog = 1;
    }
    let alarm=0;        // pošiljamo čas in alarm....
    if (game.cellOpen){
        alarm=1;
    }
    let lighting = 0;           // samo Lambert
    if (blinnPhongOn) {
        lighting = 1;           // BlinnPhong.. to ko pritisnemo L
    }

    // položaj kamere = zadnji stolpec njene matrike sveta (mesta 12, 13, 14)
    const cam = playerCamera.getComponent(Transform)!.worldMatrix;

    gpuDevice.queue.writeBuffer(renderState.digBuffer, 0, new Float32Array([
        game.digProgress, fog, performance.now() / 1000, alarm,      // kopanje, megla, ČAS IN ALARM
        cam[12], cam[13], cam[14], lighting,      // položaj kamere x, y, z (lightning je to al je L al BP)
    ]));
     updateBuffers(renderState, scene!);
    renderScene(renderState, scene!);
}

function frame() {
    update();
    render();
    requestAnimationFrame(frame);
}

requestAnimationFrame(frame);