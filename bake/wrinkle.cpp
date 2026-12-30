// Reduced shell for a closely fitted glove. All lengths in mm, time in s,
// load in N. The armature supplies tangential motion. Solve for the remaining
// normal coordinate using the deformed metric, bending and contact bounds.
#include <vector>
#include <string>
#include <fstream>
#include <iostream>
#include <algorithm>
#include <cmath>
#include <cassert>
using namespace std;
const string root="build/";
template<class T> vector<T> load(string file){
  ifstream f(root+file,ios::binary|ios::ate);
  if(!f)throw runtime_error(file);
  vector<T> v(f.tellg()/sizeof(T)); f.seekg(0);
  if(!f.read((char*)v.data(),v.size()*sizeof(T)))throw runtime_error(file);
  return v;
}
struct V{float x,y,z; V operator-(V a)const{return{x-a.x,y-a.y,z-a.z};}
  float dot(V a)const{return x*a.x+y*a.y+z*a.z;}
  float norm2()const{return dot(*this);}};
struct Attr{float cap,seam,cuff,wear;};
struct Edge{int a,b;float inv,memb,bend,shorten;};
struct Node{float area,E,B,k,amp,tack;};
float ramp(float x){x=clamp(x,0.f,1.f);return x*x*(3-2*x);}
float sq(float x){return x*x;}
int main(int argc,char**argv){
 const auto skin=load<V>("skin.f32"),normal=load<V>("normal.f32"),strain=load<V>("strain.f32");
 const auto zone=load<float>("zone.f32"),limit=load<float>("limit.f32");
 const auto shape=load<V>("relief.f32"),cut=load<V>("pattern.f32"),sew=load<V>("sew.f32");
 const auto pattern=load<float>("cut.f32");
 const auto trim=load<Attr>("trim.f32"); const auto tri=load<unsigned>("tri.u32");
 const int n=zone.size(),F=skin.size()/n;
 assert(limit.size()==skin.size()&&normal.size()==skin.size()&&strain.size()==skin.size());
 vector<Node> v(n);
 for(int i=0;i<n;i++){
   const float tip=zone[i]?ramp(.5f+trim[i].cap*.45f):0;
   const float patch=ramp(.5f+pattern[i]*.75f);
   const float cuff=ramp((trim[i].cuff+2)*.25f);
   const float lock=(1-ramp((cut[i].y+31)/9))*(zone[i]?0:1);
   const float grip=tip*(.5f+.5f*ramp(-sew[i].y*2));
   // Effective stretch stiffness in N/mm, flexural rigidity in N mm.
   // Bonding the reinforcement or coating raises D and reduces freedom.
   v[i]={0, .13f+.07f*grip, (zone[i]?.0022f:.005f)*(1+2*patch+3*grip),
     .0016f+.004f*patch+.0035f*grip+.0004f*cuff+.028f*lock,
     (1-.91f*lock)*(1-.59f*patch)*(1-.67f*grip),.0f};
 }
 vector<Edge> edges;
 for(size_t j=0;j<tri.size();j+=3){
   int a=tri[j],b=tri[j+1],c=tri[j+2];
   V u=skin[b]-skin[a],w=skin[c]-skin[a];
   float area=sqrtf(max(0.f,u.norm2()*w.norm2()-sq(u.dot(w))))/6;
   for(int i:{a,b,c})v[i].area+=area;
 }
 for(int i=0;i<n;i++)v[i].area=clamp(v[i].area,.45f,5.f);
 // Triangles are paired by the subdivision code. Share edge quadrature
 // between warp, weft and the two diagonal biases of the sheet.
 for(size_t j=0;j<tri.size();j+=6){
   for(int l=0;l<6;l++){
     constexpr int from[]={0,1,2,5,0,1}, to[]={1,2,5,0,2,5};
     int a=tri[j+from[l]], b=tri[j+to[l]];
     if(l<4&&a>b)continue;
     float r2=(skin[a]-skin[b]).norm2();
     if(r2<.04f)continue;
     float inv=1/max(.72f,r2);
     float dt=(zone[a]&&zone[b])?sew[a].z-sew[b].z:cut[a].y-cut[b].y;
     float along=min(1.f,sq(dt)/r2);
     float A=.5f*(v[a].area+v[b].area)*(l<4?.71f:.19f);
     float E=.5f*(v[a].E+v[b].E)+.095f*along;
     float preload=clamp(.5f*(strain[a].y+strain[b].y)-1,0.f,.20f);
     float s=.96f-preload*(1-.7f*along);
     edges.push_back({a,b,inv,A*E*inv,A*inv,s*s*r2});
     v[a].tack+=A*inv;v[b].tack+=A*inv;
   }
 }
 // Bending is a symmetric graph biharmonic with a lumped area metric.
 // h is the additional displacement relative to the sewn-in folds.
 vector<float> h(n),last(n),prev(n),lap(n),rhs(n),grad(n),diag(n),top(n),bottom(n),base(n),seed(n);
 vector<float> stress(edges.size());
 for(int i=0;i<n;i++){
   const auto& p=cut[i];
   seed[i]=.042f*sinf(.9f*p.y+.21f*p.x+.18f*p.z)*cosf(.53f*p.z-.39f*p.x)
       +.017f*sinf(.74f*p.x-.44f*p.y+.22f*p.z)+shape[i].y*.079f;
 }
 // Implicit damped integration. Warm start in the closing hold of the
 // previous cycle to avoid a special first frame or playback state.
 const int sweeps=argc>1?stoi(argv[1]):14;
 ofstream out(root+"height.f32",ios::binary);
 const float dt=1.f/30, mass=.225e-9f, inertia=mass/(dt*dt), damping=.000019f/dt;
 double energy=0,peak=0,worst=0;
 for(int step=-40;step<F;step++){
   int f=(step+F)%F,now=f*n,old=((f+F-1)%F)*n,next=((f+1)%F)*n;
   const V* p=&skin[now];
   for(int i=0;i<n;i++){
     V s=strain[now+i];
     float shortest=sqrtf(max(.01f,.5f*(sq(s.x)+sq(s.y)-sqrtf(sq(sq(s.x)-sq(s.y))+4*sq(s.x*s.y*s.z)))));
     float gate=ramp((1-shortest-.018f)*9);
     float compress=clamp((1-s.x)*.85f+(1-s.y)*.36f,-.36f,.38f);
     float loft=shape[i].x+shape[i].y*(1+compress*1.65f*v[i].amp);
     base[i]=loft;
     float bound=limit[now+i]-loft;
     top[i]=min(bound,.96f*v[i].amp);
     bottom[i]=min(top[i],-.26f*v[i].amp);
     V acc=(skin[next+i]-p[i])-(p[i]-skin[old+i]);
     float inertial=clamp(-inertia*acc.dot(normal[now+i]),-.00010f,.00010f);
     rhs[i]=v[i].area*(damping*last[i]+inertia*(2*last[i]-prev[i])+inertial+
         v[i].k*seed[i]*gate*v[i].amp);
     h[i]=clamp(last[i],bottom[i],top[i]);
   }
   for(size_t j=0;j<edges.size();j++){
     const auto& e=edges[j];
     // Relaxed compression accounts for slip and loop tightening before
     // out-of-plane buckling. Tensile stress suppresses corrugation.
     float x=.5f*((p[e.a]-p[e.b]).norm2()-e.shorten)*e.inv;
     stress[j]=clamp(x*(x<0?.55f:.64f),-.135f,.22f);
   }
   for(int pass=0;pass<sweeps;pass++){
     for(int i=0;i<n;i++){
       const auto& u=v[i];float k=(u.k+damping+inertia)*u.area;
       lap[i]=0;grad[i]=k*h[i]-rhs[i];
       diag[i]=k+2*u.B*sq(u.tack)/u.area;
     }
     for(size_t j=0;j<edges.size();j++){
       const auto& e=edges[j];
       float d=h[e.a]-h[e.b],stretch=.5f*d*d*e.inv;
       float force=e.memb*(stress[j]+stretch)*d;
       float K=e.memb*(abs(stress[j])+3*stretch);
       grad[e.a]+=force;grad[e.b]-=force;
       diag[e.a]+=K;diag[e.b]+=K;
       lap[e.a]+=e.bend*d;lap[e.b]-=e.bend*d;
     }
     for(int i=0;i<n;i++)lap[i]*=v[i].B/v[i].area;
     for(const auto& e:edges){
       float d=e.bend*(lap[e.a]-lap[e.b]);
       grad[e.a]+=d;grad[e.b]-=d;
     }
     for(int i=0;i<n;i++){
       float delta=clamp(.48f*grad[i]/diag[i],-.075f,.075f);
       h[i]=clamp(h[i]-delta,bottom[i],top[i]);
     }
   }
   for(int i=0;i<n;i++){
     prev[i]=last[i];last[i]=h[i];
     if(step>=0){
       energy+=h[i]*h[i];peak=max(peak,double(abs(h[i])));
       worst=max(worst,double(abs(h[i]-prev[i])));
     }
     if(!isfinite(h[i]))return 1;
   }
   if(step>=0)out.write((char*)h.data(),n*sizeof(float));
   if(step%100==0)cout<<"frame "<<step<<endl;
 }
 cout<<edges.size()<<" edges, normal offset rms "<<sqrt(energy/(n*F))<<" peak "<<peak<<" peak step "<<worst<<" mm\n";
}
