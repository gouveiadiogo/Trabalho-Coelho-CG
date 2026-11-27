import { phongUniforms } from "./phong.js";

export default /* wgsl */ `
${phongUniforms}
struct VertexOutput {
  @builtin(position) position : vec4f,
  @location(0) color : vec4f,
  @location(1) viewPosition : vec3f,
  @location(2) viewNormal : vec3f,
};

@vertex
fn main(
  @location(0) position : vec4f,
  @location(1) color : vec4f,
  @location(2) normal : vec4f,
) -> VertexOutput {
  let modelView = uniforms.view * uniforms.model;
  let viewPosition = modelView * position;

  var output : VertexOutput;
  output.position = uniforms.projection * viewPosition;
  output.color = color;
  output.viewPosition = viewPosition.xyz;
  output.viewNormal = (uniforms.normalMatrix * normal).xyz;
  return output;
}
`;
