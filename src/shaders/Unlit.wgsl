struct VertexInput { //kaj dobi notr... pdoatki o ene ogljišli
    @location(0) position: vec3f,   //x y z
    @location(1) normal: vec3f,      // smer v katero "gleda"
    @location(2) uv: vec2f,         //kordinate na teksturi
    @location(3) tangent: vec3f,   //ttangenta                          //@location(n) pove, iz katerega atributa vertex bufferja se ta podatek prebere. 
                                                                        //Te številke se morajo ujemati z     const vertexLayout: GPUVertexBufferLayout =  v rednerers /unlitredneder.ts
}

struct SkinnedVertexInput {  //enako kto zgoraj samo še kosti
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv: vec2f,
    @location(3) tangent: vec3f,
    @location(4) joints: vec4u,
    @location(5) weights: vec4f
}

struct VertexOutput {  //kar shader preda naprej
    @builtin(position) clipPosition: vec4f, //KJE je ogljiče
    @location(0) uv: vec2f,
    @location(1) normal: vec3f,
    @location(2) position: vec3f,   // položaj v koordinatah SVETA (za točkasto luč)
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

//podatki v skupinah glede na to KAKO POGOSTO se spreminjajo.... 
@group(0) @binding(0) var<uniform> camera: Camera;          //GROUP(0) kamera in luč - 1x na frame,, kje je kamera kam gleda....
@group(0) @binding(1) var<uniform> light: Light;
@group(1) @binding(0) var<uniform> model: Model;            //GROUP(1) za vsak objekt drugačen...  
@group(2) @binding(0) var<uniform> color: vec4f;            //Group(2) color texxture in texture sampler.. v fragment se uproabta  let materialColor = textureSample(baseTexture, textureSampler, input.uv);
@group(2) @binding(1) var baseTexture: texture_2d<f32>;         //basetexture so teksli slike.. npr tekstura opeke..poddatki
@group(2) @binding(2) var textureSampler: sampler;              //sampler so neka pravila... kako perbrat barvo ven... mi imamo samo enega.. nearest(to je privzeto) to je tako kockasto - je SPREMENJEN na LINEAR..8bilinear filtering))
@group(3) @binding(0) var<storage, read> jointMatrices: array<mat4x4f>;

@vertex
fn vertex(input: VertexInput) -> VertexOutput {
    var output: VertexOutput;
    let world = model.matrix * vec4f(input.position, 1.0);          //lokalno pretvori v world...
    output.clipPosition = camera.projection * camera.view * world;             // model --> view ---> projecton (MVP=.. DOBIMO CLIPSPACE    )
    output.position = world.xyz;                                        //SE SHRANI POZICIJA V SVETU    
    output.normal = (model.normalMatrix * vec4f(input.normal, 0.0)).xyz;      // normalo onre v "svet" 0.0 je zato ker je normalan smer in nočmo da jo translacija remakne.. gor pri world je 1 ker je točka
    output.uv = input.uv;
    return output;
}

@vertex
fn vertexSkinned(input: SkinnedVertexInput) -> VertexOutput {       //za modele s kostmi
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

@fragment                           //builtin je vgrajena vrednost
fn fragment(input: VertexOutput, @builtin(front_facing) frontFacing: bool) -> @location(0) vec4f {      //7barva vsakega piskla...tekstura..osvetlitev
    let materialColor = textureSample(baseTexture, textureSampler, input.uv);       //prebere  terksutre...
                                                //kaj beri    kako beri      kje beri

    
             
    var N = vec3f(0.0, 1.0, 0.0);               //priprava normale
    if (length(input.normal) > 0.0001) {
        N = normalize(input.normal); // Normale je treba po interpolaciji ponovno normalizirati.
    }
    if (!frontFacing) {         // Ploskve celice vidimo z obeh strani, zato normalo obrnemo,
        N = -N;             // če gledamo zadnjo stran ploskve (dvostranska osvetlitev). 
    }

    // Lambertov model s točkasto lučjo (vaje: Osvetljevanje)
    let toLight = light.position.xyz - input.position;  //vektor od piskla do luči
    let L = normalize(toLight);     //smer
    let distance = length(toLight);             //razdalja
    let attenuation = 1.0 / (1.5* distance * distance);       //intenziteta svetlobe se zmanjšuje s kvadratom razdalje -- ker je bila zelo močna luč, je dodamo 1.5.. akr pomeni da se attenuaton deli še z 1.5 kar naredi liso manjšo.. 
    let lambertFactor = max(dot(L, N), 0.0) * light.color.rgb * attenuation;
                                        //dot (L,N).. kosinus kota met normalo površine in smejro luči -- ko je pravokotno je 1 ko je luč pod kotom 60 je 0.5 ...
                                //max poreže neg vrednosti... ker če je stran obrnjena površina da dot negativno..  nato množi z barvo luči in slabljnejm
    // ambientna osvetlitev
    let ambientFactor = light.ambient.rgb;

    return vec4f(materialColor.rgb * (lambertFactor + ambientFactor), materialColor.a);     //končna barva je barva teksture krat (fdifuzna + ambientna)
}