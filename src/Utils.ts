import { vec4 } from "gl-matrix";
import type { Component } from "./Component.ts";
import { Mesh } from "./components/Mesh.ts";
import { Transform, TransformType } from "./components/Transform.ts";
import { BasicMaterial, Material } from "./data/Material.ts";
import { Entity } from "./Entity.ts";
import { Primitive } from "./data/Primitive.ts";



/**
 * This is an auxiliary type needed in some function inputs that require
 * passing component types, e.g. Scene.getEntitiesByComponent
 */
export type ComponentConstructor<T extends Component = Component> = new (...args: any[]) => T;
export type MaterialConstructor<T extends Material = Material> = new (...args: any[]) => T;


/**
 * Creates a cube entity.
 * @returns An entity with mesh and transform
 */
export async function createCube() {
    const vertices = new Float32Array([
        -1, -1, -1,     0, 0, 0,    0, 0,   0, 0, 0,
        -1, -1,  1,     0, 0, 1,    0, 1,   0, 0, 0,
        -1,  1, -1,     0, 1, 0,    1, 0,   0, 0, 0,
        -1,  1,  1,     0, 1, 1,    1, 1,   0, 0, 0,
         1, -1, -1,     1, 0, 0,    0, 0,   0, 0, 0,
         1, -1,  1,     1, 0, 1,    0, 1,   0, 0, 0,
         1,  1, -1,     1, 1, 0,    1, 0,   0, 0, 0,
         1,  1,  1,     1, 1, 1,    1, 1,   0, 0, 0,
    ]);

    const indices = new Uint32Array([
        0, 1, 2,    2, 1, 3,
        4, 0, 6,    6, 0, 2,
        5, 4, 7,    7, 4, 6,
        1, 5, 3,    3, 5, 7,
        6, 2, 7,    7, 2, 3,
        1, 0, 5,    5, 0, 4,
    ]);
    
    const texture = await createTempTexture([1, 1, 1, 1]);
    const material = new BasicMaterial(texture, vec4.fromValues(0.5, 1, 0, 1));

    const cube = new Entity();
    const mesh = new Mesh();
    mesh.addPrimitive(new Primitive(vertices, indices, material));
    const transform = new Transform(TransformType.Free);
    cube.addComponent(mesh);
    cube.addComponent(transform);
    return cube;
}


/**
 * Creates a texture image of the size of 1 pixel.
 * The function returns a promise.
 * @param color color of the 1-pixel texture
 * @returns an image bitmap
 */
export async function createTempTexture(color?: vec4) {
    const raw = new Uint8ClampedArray(4); //4 bajti
    const col = color ?? vec4.fromValues(1, 0, 0, 1);
    raw[0] = col[0] * 255;      //R
    raw[1] = col[1] * 255;     //G
    raw[2] = col[2] * 255; //B
    raw[3] = col[3] * 255; //Alpha
    const texture = new ImageData(raw, 1, 1);
    const bitmap = await createImageBitmap(texture);
    return bitmap;
}

/**
 *  Kocka od -1 do 1, sestavljena iz 6 ploskev.
 * Vsaka ploskev je kvadrat iz 4 oglišč (kot createPlane), skupaj 24 oglišč.
 * Vsaka ploskev ima SVOJO normalo, zato je osvetlitev pravilna.
 * @param texture       slika za vse ploskve
 * @param t         kolikokrat se tekstura ponovi na ploskvi
 */
export function createBox(texture: ImageBitmap, t: number): Entity {            //funkcija ki nardi kocko iz 6 ploskev...
    // za vsako ploskev: n = normala (kam gleda), u in v = smeri po ploskvi
    // 11 števil na oglišče (kot v createPlane):
    // položaj (3),     normala (3),   uv (2),   tangenta (3, shader je ne uporablja)
    const vertices = new Float32Array([
        // ZGORNJA ploskev (y = 1), normala gleda gor
        -1,  1, -1,     0,  1,  0,     0, 0,     0, 0, 0,
         1,  1, -1,     0,  1,  0,     t, 0,     0, 0, 0,
        -1,  1,  1,     0,  1,  0,     0, t,     0, 0, 0,
         1,  1,  1,     0,  1,  0,     t, t,     0, 0, 0,

        // SPODNJA ploskev (y = -1), normala gleda dol
        -1, -1, -1,     0, -1,  0,     0, t,     0, 0, 0,
         1, -1, -1,     0, -1,  0,     t, t,     0, 0, 0,
        -1, -1,  1,     0, -1,  0,     0, 0,     0, 0, 0,
         1, -1,  1,     0, -1,  0,     t, 0,     0, 0, 0,

        // SPREDNJA ploskev (z = 1), normala gleda naprej (+z)
        -1,  1,  1,     0,  0,  1,     0, 0,     0, 0, 0,
         1,  1,  1,     0,  0,  1,     t, 0,     0, 0, 0,
        -1, -1,  1,     0,  0,  1,     0, t,     0, 0, 0,
         1, -1,  1,     0,  0,  1,     t, t,     0, 0, 0,

        // ZADNJA ploskev (z = -1), normala gleda nazaj (-z)
         1,  1, -1,     0,  0, -1,     0, 0,     0, 0, 0,
        -1,  1, -1,     0,  0, -1,     t, 0,     0, 0, 0,
         1, -1, -1,     0,  0, -1,     0, t,     0, 0, 0,
        -1, -1, -1,     0,  0, -1,     t, t,     0, 0, 0,

        // DESNA ploskev (x = 1), normala gleda desno (+x)
         1,  1,  1,     1,  0,  0,     0, 0,     0, 0, 0,
         1,  1, -1,     1,  0,  0,     t, 0,     0, 0, 0,
         1, -1,  1,     1,  0,  0,     0, t,     0, 0, 0,
         1, -1, -1,     1,  0,  0,     t, t,     0, 0, 0,

        // LEVA ploskev (x = -1), normala gleda levo (-x)
        -1,  1, -1,    -1,  0,  0,     0, 0,     0, 0, 0,
        -1,  1,  1,    -1,  0,  0,     t, 0,     0, 0, 0,
        -1, -1, -1,    -1,  0,  0,     0, t,     0, 0, 0,
        -1, -1,  1,    -1,  0,  0,     t, t,     0, 0, 0,
    ]);
    const tangents = [[1, 0, 0], [1, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 0, -1], [0, 0, 1]];  //ćkatla ima 6 ploskev, zato 6 tangent v istem vrstnem redu
    for (let i = 0; i < 24; i++) {
        vertices.set(tangents[Math.floor(i / 4)], i * 11 + 8); //Vsaka ploskev ima 4 oglišča zato i / 4. Oglišče ima 11 števil in tangenta je na mestih 8, 9 in 10, zato i * 11 + 8.
    }
    // vsaka ploskev = 2 trikotnika (enako kot v createPlane: 0,2,1 in 1,2,3),
    // le da se pri vsaki naslednji ploskvi številke zamaknejo za 4
    const indices = new Uint32Array([
         0,  2,  1,    1,  2,  3,   // zgornja
         4,  6,  5,    5,  6,  7,   // spodnja
         8, 10,  9,    9, 10, 11,   // sprednja
        12, 14, 13,   13, 14, 15,   // zadnja
        16, 18, 17,   17, 18, 19,   // desna
        20, 22, 21,   21, 22, 23,   // leva
    ]);

    const material = new BasicMaterial(texture, vec4.fromValues(1, 1, 1, 1));
    const mesh = new Mesh();
    mesh.addPrimitive(new Primitive(vertices, indices, material));

    const box = new Entity();
    box.addComponent(mesh);
    box.addComponent(new Transform(TransformType.Free));
    return box;

}
