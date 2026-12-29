/**
 * Lightning from the approved rendering in #1545.
 * Uses the renderer's shared FL, BX, BS uniforms and fbm noise helper.
 * Apply after precipitation and before tone mapping/dither, with cloud
 * opacity c from the cloud chunk. Colours below are reference constants.
 */
export const lightningGLSL = `
vec3 applyLightning(vec3 col, vec2 uv, float aspect, float c) {
  col += FL * vec3(.75,.8,1.) * (.25+c*.9);
  if (FL > .35) {
    float bx = BX + (fbm(vec2(uv.y*7.,BS))-.5)*.16
                  + (fbm(vec2(uv.y*30.,BS+3.))-.5)*.03;
    float w = abs(uv.x-bx)*aspect;
    col += vec3(.9,.93,1.) * (exp(-w*900.)+exp(-w*120.)*.35)
           * step(uv.y,.78) * FL;
  }
  return col;
}
`;
