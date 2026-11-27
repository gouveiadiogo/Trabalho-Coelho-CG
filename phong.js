import { createNormalMat4, multiplyMat4 } from "./lib/utils.js";

export const phongUniformSize = 88;

export function updatePhongUniform(data, model, view, projection, lighting, material) {
  data.set(model, 0);
  data.set(view, 16);
  data.set(projection, 32);
  data.set(createNormalMat4(multiplyMat4(view, model)), 48);

  // Cada luz ocupa dois vec4: posição no mundo e intensidade RGB.
  data.set(lighting.lights[0].position, 64);
  data.set(lighting.lights[0].intensity, 68);
  data.set(lighting.lights[1].position, 72);
  data.set(lighting.lights[1].intensity, 76);
  data.set(lighting.ambient, 80);
  data.set([material.ambient, material.diffuse, material.specular, material.shininess], 84);
}

export const phongUniforms = /* wgsl */ `
struct PointLight {
  position : vec4f,
  intensity : vec4f,
};

struct Uniforms {
  model : mat4x4f,
  view : mat4x4f,
  projection : mat4x4f,
  normalMatrix : mat4x4f,
  lights : array<PointLight, 2>,
  ambient : vec4f,
  material : vec4f,
};

@group(0) @binding(0) var<uniform> uniforms : Uniforms;
`;

export const phongLighting = /* wgsl */ `
fn phong(baseColor : vec3f, viewPosition : vec3f, viewNormal : vec3f) -> vec3f {
  let normal = normalize(viewNormal);
  let cameraDir = normalize(-viewPosition);
  let material = uniforms.material;
  var color = uniforms.ambient.rgb * material.x * baseColor;

  for (var i = 0u; i < 2u; i++) {
    let light = uniforms.lights[i];
    // A luz fica fixa no mundo. O cálculo usa coordenadas da câmera.
    let viewLightPosition = (uniforms.view * light.position).xyz;
    let lightDir = normalize(viewLightPosition - viewPosition);
    let diffuseFactor = max(dot(normal, lightDir), 0.0);

    if (diffuseFactor > 0.0) {
      let reflected = reflect(-lightDir, normal);
      let specularFactor = pow(max(dot(reflected, cameraDir), 0.0), material.w);
      let diffuse = material.y * diffuseFactor * baseColor;
      let specular = vec3f(material.z * specularFactor);
      color += light.intensity.rgb * (diffuse + specular);
    }
  }

  return color;
}
`;
