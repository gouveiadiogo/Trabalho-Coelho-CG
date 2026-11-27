import { phongUniforms, phongLighting } from "./phong.js";

export default /* wgsl */ `
${phongUniforms}
${phongLighting}

@fragment
fn main(
  @location(0) color : vec4f,
  @location(1) viewPosition : vec3f,
  @location(2) viewNormal : vec3f,
) -> @location(0) vec4f {
  let baseColor = color.rgb;
  return vec4f(phong(baseColor, viewPosition, viewNormal), 1.0);
}
`;
