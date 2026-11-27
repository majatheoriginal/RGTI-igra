import { vec3, vec4 } from "gl-matrix";
import { Mesh } from "./components/Mesh.ts";
import { Transform, TransformType } from "./components/Transform.ts";
import { BasicMaterial } from "./data/Material.ts";
import { Primitive } from "./data/Primitive.ts";
import { Entity } from "./Entity.ts";

/**
 * Ustvari ravno kvadratno ploskev, ki leži na osema X in Z (obrnjena navzgor).
 * ogrodje uporablja 11 števil  na oglišče in os Y kaže navzgor (na vajah je navzgor kazala os Z).
 * @param size dolžina stranice ploskve
 * @param texture slika, s katero prekrijemo ploskev
 * @param tiles kolikokrat se tekstura ponovi čez ploskev
 * @param height višina (y) ploskve
 */
export function createPlane(size: number, texture: ImageBitmap, tiles: number, height: number) {
    // polovica stranice: ploskev sega od -h do h (npr. size 60 -> od -30 do 30)
    const h = size / 2;

    //  11 števil na oglišče (44 B), enako kot layout oglišč v UnlitRenderer:
    // položaj (3), normala (3), teksturne koordinate uv (2), tangenta (3)
    const vertices = new Float32Array([
        -h, 0, -h,    0, 1, 0,    0,     0,        1, 0, 0,
         h, 0, -h,    0, 1, 0,    tiles, 0,        1, 0, 0,
        -h, 0,  h,    0, 1, 0,    0,     tiles,    1, 0, 0,
         h, 0,  h,    0, 1, 0,    tiles, tiles,    1, 0, 0,
    ]);

       // dva trikotnika, ki skupaj tvorita kvadrat; vrstni red oglišč je izbran
    // tako, da je sprednja stran (front facing) obrnjena navzgor
    const indices = new Uint32Array([
        0, 2, 1,
        1, 2, 3,
    ]);

    const material = new BasicMaterial(texture, vec4.fromValues(1, 1, 1, 1));       //ustvari se nov material iz teksture in barve.. čeprav najin shader ne uporablja barve splo.
    const mesh = new Mesh();
    mesh.addPrimitive(new Primitive(vertices, indices, material));

    const transform = new Transform(TransformType.Free);
    transform.location = vec3.fromValues(0, height, 0);

    const plane = new Entity();
    plane.name = "Ground";
    plane.addComponent(mesh);
    plane.addComponent(transform);
    return plane;
}