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
    @location(3) tangent: vec3f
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
    direction: vec4f,
}
struct Lights {
    ambient: vec4f,                 // ambientna osvetlitev, w = število luči
    items: array<Light, 8>,         // seznam luči
}
struct Frame {
    digProgress: f32,   // napredek kopanja
    fogOn: f32,         // 1 = megla vklopljena, 0 = izklopljena
    time: f32,          // pđ
    alarmOn: f32,          // 
    cameraPos: vec4f,   // mesta 4-7: položaj kamere v svetu
}

//podatki v skupinah glede na to KAKO POGOSTO se spreminjajo.... 
@group(0) @binding(0) var<uniform> camera: Camera;          //GROUP(0) kamera in luč - 1x na frame,, kje je kamera kam gleda....zdej tud digPorgress
@group(0) @binding(1) var<uniform> lights: Lights;
@group(0) @binding(2) var<uniform> frame: Frame;   //tuki je blo prej digProgress
@group(1) @binding(0) var<uniform> model: Model;            //GROUP(1) za vsak objekt drugačen...  
@group(2) @binding(0) var<uniform> color: vec4f;            //Group(2) color texxture in texture sampler.. v fragment se uproabta  let materialColor = textureSample(baseTexture, textureSampler, input.uv);
@group(2) @binding(1) var baseTexture: texture_2d<f32>;         //basetexture so teksli slike.. npr tekstura opeke..poddatki
@group(2) @binding(2) var textureSampler: sampler;              //sampler so neka pravila... kako perbrat barvo ven... mi imamo samo enega.. nearest(to je privzeto) to je tako kockasto - je SPREMENJEN na LINEAR..8bilinear filtering))
@group(3) @binding(0) var<storage, read> jointMatrices: array<mat4x4f>;
@group(2) @binding(3) var normalTexture: texture_2d<f32>;


@vertex
fn vertex(input: VertexInput) -> VertexOutput {
    var output: VertexOutput;
    let world = model.matrix * vec4f(input.position, 1.0);          //lokalno pretvori v world...
    output.clipPosition = camera.projection * camera.view * world;             // model --> view ---> projecton (MVP=.. DOBIMO CLIPSPACE    )
    output.position = world.xyz;                                        //SE SHRANI POZICIJA V SVETU    
    output.normal = (model.normalMatrix * vec4f(input.normal, 0.0)).xyz;      // normalo onre v "svet" 0.0 je zato ker je normalan smer in nočmo da jo translacija remakne.. gor pri world je 1 ker je točka
    output.uv = input.uv;
    output.tangent = (model.matrix * vec4f(input.tangent, 0.0)).xyz;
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

fn getNormal(N: vec3f, tangent: vec3f, uv: vec2f) -> vec3f {
    var map = textureSample(normalTexture, textureSampler, uv).xyz;
    map = map * 255.0 / 127.0 - 128.0 / 127.0;

    if (length(tangent) < 0.0001) {
        return N;
    }
    let T = normalize(tangent - N * dot(tangent, N));
    let B = cross(N, T);
    let TBN = mat3x3f(T, B, N);
    return normalize(TBN * map);
}

//----------
// MEGLA
//----
const FOG_COLOR = vec3f(0.08, 0.18, 0.12);   // svetlejša zelenkasta megla
const FOG_DENSITY = 0.05;                    // gostota megle
fn applyFog(color: vec3f, worldPos: vec3f) -> vec3f {
    if (frame.fogOn < 0.5) {                          // megla izklopljena (tipka F)
        return color;
    }
    let d = length(frame.cameraPos.xyz - worldPos);   // razdalja kamera–piksel
    let f = 1.0 - exp(-FOG_DENSITY * d);              // f = 1 - e^(-ρd)
    return mix(color, FOG_COLOR, f);                  // (1 - f) * barva + f * megla
}

// ----------
// BLINN PHONG
// ----
const KS = 0.5; //kako močno se sveti.. jakost zrcalnega odboja
const P = 32.0;  //koeficient zrclnega odboja.. to je tisto akr je v formuli potenca





//----------
// ANIMIRAN SENČILNIK
//----

// utripanje: vsake 4 s nekajkrat zatrepeta
fn flicker(t: f32) -> f32 {
    let c = t % 4.0;  // cikel 4 sekunde
    
    if (c > 3.0  && c < 3.06) { return 0.15; }        // kratek utrip
    if (c > 3.15 && c < 3.3)  { return 0.05; }        // skoraj ugasne
    if (c >= 3.3 && c < 3.36) { return 0.15; }        // napol se vrne
    if (c > 3.45 && c < 3.6)  { return 0.05; }        // še enkrat ugasne
    return 1.0;                                       // na polno sveti
}

// spremeni barvo svetilke glede na številko: 3 navadna, 4 utripa, 5 alarm--- 
//SENČILNIK GLED AKAJ IMA.. ČE JE 4 UTRIPAJ E JE 5 JE ALARM....
fn animateLight(base: vec3f, tag: f32) -> vec3f {
    if (tag > 3.5 && tag < 4.5) {                             // 4 = utripa
        return base * flicker(frame.time);
    }
    if (tag > 4.5 && frame.alarmOn > 0.5) {                   // 5 = alarm, ko so vrata odprta
        let pulse = 0.5 + 0.5 * sin(frame.time * 6.0);        // 0..1
        return vec3f(1.0, 0.15, 0.1) * length(base) * (0.6 + 1.4 * pulse); }  // niha med 0.6 (nikoli čisto temno) in 2.0 (močno)   
    return base;                                              // 3 = navadna.. če ni 4 alpa 5 je pač navadna
}




@fragment                           //builtin je vgrajena vrednost
fn fragment(input: VertexOutput, @builtin(front_facing) frontFacing: bool) -> @location(0) vec4f {      //7barva vsakega piskla...tekstura..osvetlitev
    var materialColor = textureSample(baseTexture, textureSampler, input.uv);       //prebere  terksutre...
    let digProgress = frame.digProgress;
        
    if (color.a > 2.5) {        // svetilka (3, 4 ali 5): žari
        let glow = animateLight(materialColor.rgb * color.rgb, color.a);
        return vec4f(applyFog(glow, input.position), 1.0);
    }
                                                //kaj beri    kako beri      kje beri
    let normalSample = textureSample(normalTexture, textureSampler, input.uv).xyz * 2.0 - 1.0;
    
    let p = input.position - vec3f(0.9, 0.7, 0.02);  //odmik od sredine te nae razpoke
    /* if (abs(p.x) < 0.35 && abs(p.y) < 0.45 && abs(p.z) < 0.1) {     // ta funkcija rpeverj ače je piksel znotraj luknje,, in če je GA ZAVRŽE.. torej kt neka nevidna škatla okoli luknje,
    discard; //tukaj je zaenkrat samo da izbriše use kar je okoli- omejeno z nekimi šrevilkami.. mi hočmo da se te številke večajo glede na dig procces
    }  */
    let size = 0.01 + 0.97 * digProgress;    // 0.01 = razpoka, 1.0 = cela luknja
    // nazobčan rob: polmer je v vsaki smeri malo drugačen - ZA NAMIG KJE JE LUKNJA
    let angle = atan2(p.y, p.x);  //smer
    let jagged = 1.0 + 0.15 * sin(3.0 * angle + 1.0) + 0.08 * sin(7.0 * angle) + 0.05 * sin(13.0 * angle); //ta nazobćanost.. trije sinusi.. ta sin(3.0 ) npr naredi 3 valove kooli luknje.. in vsi trije dajo pol nepravilen rob
    let q = p.xy / vec2f(0.4, 0.5);

         //razdalja od lukne levo in desno...in  gor dol... in globina
    if (length(q) < 0.78 * size * jagged && abs(p.z) < 0.1) {
        discard;
    }
    let radius = (0.04 + 0.43 * digProgress) * jagged;  //polmer
    let onWall = abs(normalize(input.normal).z) > 0.5; //preveir če ploskev gleda v smeri z... torej če je to zdnja stena
    //tuk iprevermo če je pixel v tem okrušku..
    if (length(p.xy) < radius && abs(p.z) < 0.1 && onWall) { //mora bit piksel notr, je pri steni in je onWALL .. na steni - torej pobarva
        let grain = fract(sin(dot(floor(p.xy * 400.0), vec2f(12.9898, 78.233))) * 43758.5453);  //ga nardimo grainy- steno da na kvadratke, in pol piksli v enem kvadratku dobijo isto ptevilo.. nakoncu dobimo eno št med 0 in 1.. 
        let brown = vec3f(0.6, 0.48, 0.38);
        materialColor = vec4f(materialColor.rgb * brown * (0.7 + 0.3 * grain), materialColor.a); // če je grain 0 barvo pomnožimo z 0.4, če je ena pa z 0.7 in je temenjš.. 
    }
    
             
    var N = vec3f(0.0, 1.0, 0.0);               //priprava normale
    if (length(input.normal) > 0.0001) {
        N = normalize(input.normal); // Normale je treba po interpolaciji ponovno normalizirati.

    }
    if (!frontFacing) {         // Ploskve celice vidimo z obeh strani, zato normalo obrnemo,
        N = -N;             // če gledamo zadnjo stran ploskve (dvostranska osvetlitev). 
    }
     //če ploskev gledam od zadi... pobarvam ta del stene ob luknj iko gledam iz rova ven..
    if (N.z < -0.5 && abs(p.x) < 0.45 && abs(p.y) < 0.55 && abs(p.z) < 0.1) {
        let dirtGrain = fract(sin(dot(floor(p.xy * 400.0), vec2f(12.9898, 78.233))) * 43758.5453);
        materialColor = vec4f(vec3f(0.42, 0.28, 0.17) * (0.7 + 0.3 * dirtGrain), 1.0);
}
    N = getNormal(N, input.tangent, input.uv);

    // Lambertov model s točkasto lučjo (vaje: Osvetljevanje)
    // ambientna osvetlitev
    var lightSum = lights.ambient.rgb;
    let V = normalize(frame.cameraPos.xyz - input.position);  //v je smer pogleda.. pr lambert nismo rabl ker neka mat stena zgleda enako od kjerkoli gledaš.. bleščanje pa je odvisno od KJE GELAMO
    var specularSum = vec3f(0.0);  // vsota specular od vseh luči.. bomo šteli bleščnje luči

    
    for (var i = 0; i < i32(lights.ambient.w); i++) {    //od 0 do št.luči...
        let light = lights.items[i]; //vzamemo to luč...
        let toLight = light.position.xyz - input.position;  //vektor od piskla do te specifične luči
        let L = normalize(toLight);         //puscica od mene proti luci
        let distance = length(toLight);             //razdalja
        var attenuation = 1.0 / (1.0 + 0.6 * distance * distance);   // mehkejši padec: blizu največ 1, dlje pada s kvadratom razdalje: koliko svtelobe prin do mene

        if (light.color.w > 1.5) {            // 2 = reflektor
            let edge = light.direction.w;     // rob iz buffer update system(xyz w)
            let c = dot(-L, light.direction.xyz); // obratno od luci do nas in direction
            attenuation *= smoothstep(edge, mix(edge, 1.0, 0.3), c); //koliko luci pride do nas
        }

        //let attenuation = 1.0 / (2.5* distance * distance );       //intenziteta svetlobe se zmanjšuje s kvadratom razdalje -- ker je bila zelo močna luč, je dodamo 1.5.. akr pomeni da se attenuaton deli še z 1.5 kar naredi liso manjšo.. 
        //prištevamo k lučem k že obstajajo
        let lightColor = animateLight(light.color.rgb, light.position.w);   // barva luči v tem trenutku (3 navadna, 4 utripa, 5 alarm)
        lightSum += max(dot(L, N), 0.0) * lightColor * attenuation;
                                            //dot (L,N).. kosinus kota met normalo površine in smejro luči -- 1 = luč sveti naravnost na ploskev, 0 = vzporedno z njo.
                                    //max poreže neg vrednosti... ker če je stran obrnjena površina da dot negativno..  nato množi z barvo luči in slabljnejm

            //pogoja... ker mamo naštiman da s klikom na L spremeniš iz Lambret na BlinnPhong
            // 
        if (frame.cameraPos.w > 0.5 && dot(N,L) > 0.0) {
            let H = normalize(L + V); // to je na prosojnici to h= č+v / abs(l+v).. to je ta KOMPROMISNI VEKTOR.. med smerjo luči in smerjo prot kameri.. npr če kaže točn proti nromali je popolni odsev 
            let cl = lightColor * attenuation; // to je ta cl. barva in moč na tem mestu
            let nh = max(dot(N,H), 0.0 ); //kolk blizu je h normali... če je negativen max vrnee 0.0 kar pomeni da je pravokotno .. če je pozitivno vrne to število ... če je 1 kaže točno v smeri nromale
            let nhp = pow(nh, P); //damo ta izračun na potenco.. ta P je parameter zrcalnega odboja.. 
            let specular = cl * KS * nhp;
            specularSum += specular;
        
        }


        }
        // končna barva = tekstura · (ambientna + razpršena) + zrcalna (Blinn-Phong), na koncu še megla
    let litColor = materialColor.rgb * lightSum + specularSum;
    return vec4f(applyFog(litColor, input.position), materialColor.a);
}