import { Camera } from "../components/Camera.ts";
import { Transform } from "../components/Transform.ts";
import type { RenderState } from "../RenderState.ts";
import type { Scene } from "../Scene.ts";
import { Mesh } from "../components/Mesh.ts";
import type { Entity } from "../Entity.ts";
import { BasicMaterial } from "../data/Material.ts";
import { Skin } from "../components/Skin.ts";
import { Light } from "../components/Light.ts";
import { mat4, vec3 } from "gl-matrix";

export function _writeCameraBuffer(state: RenderState, entity: Entity) {
    const camera = entity.getComponent(Camera);
    const transform = entity.getComponent(Transform);

    if (!camera) {
        return;
    }
    if (!transform) {
        console.warn("Error while writing buffers: Active camera does not have a transform! Ignoring...");
        return;
    }
    const viewMatrix = transform.viewMatrix;

    if (camera.cameraBuffer) {
        state.device.queue.writeBuffer(camera.cameraBuffer, 0, viewMatrix as Float32Array);
        state.device.queue.writeBuffer(camera.cameraBuffer, 64, camera.perspectiveProjection as Float32Array);
    } else {
        console.warn("Camera buffer was not initialized! Ignoring...");
    }
}

export function _writeTransformBuffer(state: RenderState, entity: Entity) {
    const transform = entity.getComponent(Transform);
    if (!transform) {
        return;
    }

    if (transform.uniformBuffer) {
        state.device.queue.writeBuffer(transform.uniformBuffer, 0, transform.worldMatrix as Float32Array);

        // matrika normal = inverz transponirane matrike modela (kot na vajah)
        const normalMatrix = mat4.invert(mat4.create(), transform.worldMatrix) ?? mat4.create();
        mat4.transpose(normalMatrix, normalMatrix);
        state.device.queue.writeBuffer(transform.uniformBuffer, 64, normalMatrix as Float32Array);
    } else {
        console.warn("Transform buffer was not initialized! Ignoring...");
    }
}

export function _writeMeshBuffers(state: RenderState, entity: Entity) {
    const mesh = entity.getComponent(Mesh);
    if (!mesh) {
        return;
    }

    for (const primitives of mesh.primitives.values()) {
        for (const primitive of primitives) {
            if (primitive.vertexBuffer) {
                state.device.queue.writeBuffer(primitive.vertexBuffer, 0, primitive.vertices);
            } else {
                console.warn("Vertex buffer not initialized!");
            }
        
            if (primitive.indexBuffer) {
                state.device.queue.writeBuffer(primitive.indexBuffer, 0, primitive.indices);
            } else {
                console.warn("Index buffer not initialized!");
            }
        
            if (primitive.skinVertexBuffer && primitive.skinVertices) {
                state.device.queue.writeBuffer(primitive.skinVertexBuffer, 0, primitive.skinVertices);
            }
        }
    }

}

export function _writeSkinBuffer(state: RenderState, entity: Entity) {
    const skin = entity.getComponent(Skin);
    if (!skin) {
        return;
    }

    if (skin.jointMatricesBuffer) {
        state.device.queue.writeBuffer(skin.jointMatricesBuffer, 0, skin.jointMatrices);
    } else {
        console.warn("Joint matrix buffer not initialized!");
    }
}

export function _writeMaterialBuffer(state: RenderState, entity: Entity) {
    const mesh = entity.getComponent(Mesh);
    if (!mesh) {
        return;
    }

    const primitives = mesh.getPrimitivesByMaterial(BasicMaterial) ?? [];
    for (const primitive of primitives) {
        const material = primitive.material as BasicMaterial;
        if (!material.uniformBuffer) {
            console.warn("Material buffer not initialized!");
            continue;
        }

        state.device.queue.writeBuffer(material.uniformBuffer, 0, material.baseColor as Float32Array);
    }
}

//VSAK FRAME vzame podatke o luči IN JIH ZAPIŠE NA BUFFER da jih lahko sahder prebere kot loght...
export function _writeLightBuffer(state: RenderState, entity: Entity) {
    const light = entity.getComponent(Light);               //na vajah je bla luč npr fiksna in napisasn v shaderju..
    const transform = entity.getComponent(Transform);                                   
    if (!light || !transform || !light.lightBuffer) {
        return;
    }

    const m = transform.worldMatrix;   // položaj luči = zadnji stolpec matrike sveta           indeksi:  [0]  [4]  [8]  [12]      ← zadnji stolpec = TRANSLACIJA
    const c = light.color;             //npr [1 0.9 07]                                               //  [1]  [5]  [9]  [13]         (x, y, z premik)
    const k = light.intensity;                                                                         //  [2]  [6]  [10] [14]
    const a = light.ambient; 
                                                                            //  [3]  [7]  [11] [15]
                                                                                                                                                                          
    state.device.queue.writeBuffer(light.lightBuffer, 0, new Float32Array([
        m[12], m[13], m[14], 1,             // položaj luči v svetu
        c[0] * k, c[1] * k, c[2] * k, 1,    // color * intensity 
        a, a, a, 1,                         // ambient
    ]));
}

/**
 * The system that writes the data to the GPU buffers of the scene.
 * Only camera buffers, transform buffers, and skin buffers are
 * written by default.
 * @param state the render state
 * @param scene the current scene
 */
export function updateBuffers(state: RenderState, scene: Scene) {
    // We only update buffers that likely change every frame.
    // Change if your buffer update requirements are different.
    for (const entity of scene.entities) {
        _writeCameraBuffer(state, entity);
        _writeTransformBuffer(state, entity);
        _writeSkinBuffer(state, entity);
        _writeLightBuffer(state, entity);
    }
     // --- SEZNAM VSEH LUČI ---
    // [ambient, število luči] [položaj, barva, smer] [položaj, barva, smer] ...
    //    4 številke              12 za luč 0            12 za luč 1

    const lights = scene.getEntitiesByComponent(Light).slice(0, 8);   // poišči vse luči v sceni 
    const data = new Float32Array(4 + 8 * 12);       // prazen seznam:
    const a = lights[0].getComponent(Light)!.ambient;      // ambientna svetloba
    data.set([a, a, a, lights.length], 0);          // mesta 0-3: ambient (r, g, b) in ŠTEVILO LUČI, da zanka v senčilniku ve kdaj se ustavi
    for (let i = 0; i < lights.length; i++) {       // za vsako luč posebej
        const light = lights[i].getComponent(Light)!;                       // njeni podatki (barva, moč, smer, tip)
        const m = lights[i].getComponent(Transform)!.worldMatrix;           // njena matrika, iz nje dobimo položaj
        const c = light.color;          // barva, npr. [1, 0.7, 0.4]
        const k = light.intensity;      // moč
        const d = light.direction;   // smer luči, dolžina 1 (da je dot v senčilniku res kosinus)

        data.set([
            m[12], m[13], m[14], light.animation,               // položaj v svetu, w = animacija (3 navadna, 4 utripa, 5 alarm)
            c[0] * k, c[1] * k, c[2] * k, light.type,           // barva * moč, w = tip (0 točkasta, 1 usmerjena, 2 reflektor)
            d[0], d[1], d[2], Math.cos(light.outerConeAngle),   // smer, w = kosinus zunanjega kota (rob stožca reflektorja)
        ], 4 + i * 12);                              // kje začnemo pisati: luč 0 na mestu 4, luč 1 na 16, luč 2 na 28 ...
    }

    state.device.queue.writeBuffer(state.lightsBuffer, 0, data);    // cel seznam pošljemo na grafično kartico (kot pri digBuffer)

}