import { vec3 } from "gl-matrix";
import { Collider } from "./components/Collider.ts";
import { Transform, TransformType } from "./components/Transform.ts";
import { Entity } from "./Entity.ts";

// ---------------------------------------------------------------------------
// Trki (AABB) — kot v vajah, le da os Y kaže navzgor
// ---------------------------------------------------------------------------

export interface AABB {
    min: vec3;
    max: vec3;
}

/**
 * Vseh 8 oglišč enotske kocke (od -1 do 1) preslikamo v koordinate sveta
 * in poiščemo najmanjše in največje vrednosti po vseh oseh.
 */
export function getAABB(entity: Entity): AABB {
    const m = entity.getComponent(Transform)!.worldMatrix;
    const min = vec3.fromValues(Infinity, Infinity, Infinity);
    const max = vec3.fromValues(-Infinity, -Infinity, -Infinity);

    for (const x of [-1, 1]) {
        for (const y of [-1, 1]) {
            for (const z of [-1, 1]) {
                const corner = vec3.fromValues(x, y, z);
                vec3.transformMat4(corner, corner, m);
                vec3.min(min, min, corner);
                vec3.max(max, max, corner);
            }
        }
    }

    return { min, max };
}

// Škatli se prekrivata, ko se prekrivajo njuni intervali na vseh treh oseh. */
export function aabbIntersection(a: AABB, b: AABB): boolean {
    return a.min[0] < b.max[0] && a.max[0] > b.min[0]
        && a.min[1] < b.max[1] && a.max[1] > b.min[1]
        && a.min[2] < b.max[2] && a.max[2] > b.min[2];
}

/**
 * Zaznavanje in razreševanje trka v eni funkciji (kot resolveAABB na vajah).
 * Igralca (škatla `a`, položaj `position`) potisnemo iz ovire `b` vzdolž osi
 * z najmanjšim prekrivanjem.
 * @returns true, če igralec stoji NA oviri
 */
export function resolveAABB(position: vec3, velocity: vec3, a: AABB, b: AABB): boolean {
    // poiščemo os z najmanjšim prekrivanjem
    let minOverlap = Infinity;
    let minAxis = 0;
    for (let i = 0; i < 3; i++) {
        const overlap = Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i]);
        if (overlap <= 0) {
            return false; // na tej osi se intervala ne prekrivata -> ni trka
        }
        if (overlap < minOverlap) {
            minOverlap = overlap;
            minAxis = i;
        }
    }

    // predmet potisnemo stran od ovire vzdolž te osi
    const centerA = (a.min[minAxis] + a.max[minAxis]) / 2;      //sredina igralca na tej oci
    const centerB = (b.min[minAxis] + b.max[minAxis]) / 2;      //sredina OVIRE
    const direction = centerA < centerB ? -1 : 1;               //ali je desno ali levo od ovire?
    position[minAxis] += direction * minOverlap;                //potisne ga ven

    // premaknemo tudi škatlo igralca, da naslednja ovira vidi nov položaj
    a.min[minAxis] += direction * minOverlap;
    a.max[minAxis] += direction * minOverlap;

    // OS Y (navzgor) OBRAVNAVAMO POSEBEJ
    if (minAxis === 1) {
        velocity[1] = 0;
        return direction > 0; // potisnjeni navzgor -> stojimo na oviri
    }

    return false;
}

/**
 * Ustvari nevidno oviro (škatlo) brez mreže. Upodabljalnik riše le entitete
 * s komponento Mesh, zato je ovira nevidna.
 * @param center središče škatle v koordinatah sveta
 * @param halfSize polovične dolžine stranic
 */
export function createCollider(name: string, center: vec3, halfSize: vec3): Entity {
    const entity = new Entity();
    entity.name = name;

    const transform = new Transform(TransformType.Free);
    transform.location = center;
    transform.scale = halfSize;   // kocka sega od -1 do 1 -> razteg = pol velikosti
    entity.addComponent(transform);
    entity.addComponent(new Collider());

    return entity;
}