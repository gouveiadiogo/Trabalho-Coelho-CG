import { phongUniforms, phongLighting } from "./phong.js";

export default /* wgsl */ `
${phongUniforms}
${phongLighting}

@group(1) @binding(0) var floorTexture : texture_2d<f32>;
@group(1) @binding(1) var floorSampler : sampler;

@fragment
fn main(
  @location(0) uv : vec2f,
  @location(1) viewPosition : vec3f,
  @location(2) viewNormal : vec3f,
) -> @location(0) vec4f {
  let baseColor = textureSample(floorTexture, floorSampler, uv).rgb;
  return vec4f(phong(baseColor, viewPosition, viewNormal), 1.0);
}
`;
