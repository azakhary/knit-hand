export const colours = `
vec3 falseColour(float e){
   vec3 cool=vec3(.022,.285,1.48),warm=vec3(1.75,.218,.018);
   return mix(cool,warm,step(0.,e));
}
vec3 heatLayer(vec3 base,float e,float a){
   float weight=smoothstep(.022,.183,abs(e));
   vec3 colour=falseColour(e);
   float l=dot(base,vec3(.3,.6,.1));
   return mix(base,colour*(.071+2.42*l)/(1.+l),weight*a);
}`
