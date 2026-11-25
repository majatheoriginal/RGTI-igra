struct VertexInput {
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv: vec2f,
    @location(3) tangent: vec3f,
}

struct SkinnedVertexInput {
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv: vec2f,
    @location(3) tangent: vec3f,
    @location(4) joints: vec4u,
    @location(5) weights: vec4f
}

struct VertexOutput {
    @builtin(position) clipPosition: vec4f,
    @location(0) uv: vec2f,
    @location(1) normal: vec3f,
    @location(2) position: vec3f,   // položaj v koordinatah sveta (za točkasto luč)
}

struct Camera {
    view: mat4x4f,
    projection: mat4x4f
}

struct Model {
    matrix: mat4x4f,
    normalMatrix: mat4x4f,          // inverz transponirane matrike modela
}

struct Light {
    position: vec4f,                // položaj točkaste luči
    color: vec4f,                   // barva * intenziteta
    ambient: vec4f,                 // ambientna osvetlitev
}

@group(0) @binding(0) var<uniform> camera: Camera;
@group(0) @binding(1) var<uniform> light: Light;
@group(1) @binding(0) var<uniform> model: Model;
@group(2) @binding(0) var<uniform> color: vec4f;
@group(2) @binding(1) var baseTexture: texture_2d<f32>;
@group(2) @binding(2) var textureSampler: sampler;
@group(3) @binding(0) var<storage, read> jointMatrices: array<mat4x4f>;

@vertex
fn vertex(input: VertexInput) -> VertexOutput {
    var output: VertexOutput;
    let world = model.matrix * vec4f(input.position, 1.0);
    output.clipPosition = camera.projection * camera.view * world;
    output.position = world.xyz;
    output.normal = (model.normalMatrix * vec4f(input.normal, 0.0)).xyz;
    output.uv = input.uv;
    return output;
}

@vertex
fn vertexSkinned(input: SkinnedVertexInput) -> VertexOutput {
    let skin =
        input.weights.x * jointMatrices[input.joints.x] +
        input.weights.y * jointMatrices[input.joints.y] +
        input.weights.z * jointMatrices[input.joints.z] +
        input.weights.w * jointMatrices[input.joints.w];

    let worldMatrix = model.matrix * skin;
    let world = worldMatrix * vec4f(input.position, 1.0);

    var output: VertexOutput;
    output.clipPosition = camera.projection * camera.view * world;
    output.position = world.xyz;
    output.normal = (worldMatrix * vec4f(input.normal, 0.0)).xyz;
    output.uv = input.uv;
    return output;
}

@fragment
fn fragment(input: VertexOutput, @builtin(front_facing) frontFacing: bool) -> @location(0) vec4f {
    let materialColor = textureSample(baseTexture, textureSampler, input.uv);

    // Normale je treba po interpolaciji ponovno normalizirati.
    // Ploskve celice vidimo z obeh strani, zato normalo obrnemo,
    // če gledamo zadnjo stran ploskve (dvostranska osvetlitev).
    var N = vec3f(0.0, 1.0, 0.0);
    if (length(input.normal) > 0.0001) {
        N = normalize(input.normal);
    }
    if (!frontFacing) {
        N = -N;
    }

    // Lambertov model s točkasto lučjo (vaje: Osvetljevanje)
    let toLight = light.position.xyz - input.position;
    let L = normalize(toLight);
    let distance = length(toLight);
    let attenuation = 1.0 / (1.5* distance * distance);       //intenziteta svetlobe se zmanjšuje s kvadratom razdalje -- ker je bila zelo močna luč, je dodamo 1.5.. akr pomeni da se attenuaton deli še z 1.5 kar naredi liso manjšo.. 
    let lambertFactor = max(dot(L, N), 0.0) * light.color.rgb * attenuation;

    // ambientna osvetlitev
    let ambientFactor = light.ambient.rgb;

    return vec4f(materialColor.rgb * (lambertFactor + ambientFactor), materialColor.a);
}