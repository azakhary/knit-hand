// Build with c++ -std=c++17 -O3 -pthread bake/contact.cpp -o build/contact
// build/contact [threads [first_frame frame_count]]
// A range is diagnostic only. Full runs publish limit.f32 in frame-major order.
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

using std::vector;
using Id = uint32_t;
constexpr float freeLimit=5, clearance=.10f, radius=2*freeLimit+clearance;
constexpr float localSpan=18; // mm along the same sleeve, outside adjacent flexion folds
const std::string dir="build/";

struct V {
    float x,y,z;
    V operator+(V a) const {return {x+a.x,y+a.y,z+a.z};}
    V operator-(V a) const {return {x-a.x,y-a.y,z-a.z};}
    V operator*(float k) const {return {x*k,y*k,z*k};}
    float at(int i) const {return i==0?x:i==1?y:z;}
};
struct Tri {Id a,b,c;};
static_assert(sizeof(V)==12 && sizeof(Tri)==12);
float dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
V unit(V a){return a*(1/std::sqrt(std::max(1e-20f,dot(a,a))));}
float ramp(float lo,float hi,float v){
    float t=std::clamp((v-lo)/(hi-lo),0.f,1.f);
    return t*t*(3-2*t);
}

// Closest point on the triangle, retaining barycentric weights to interpolate
// the fabric normal continuously through each edge and vertex Voronoi region.
V weights(V p,V a,V b,V c){
    V ab=b-a, ac=c-a, ap=p-a;
    float d1=dot(ab,ap), d2=dot(ac,ap);
    if(d1<=0 && d2<=0)return {1,0,0};
    V bp=p-b;
    float d3=dot(ab,bp), d4=dot(ac,bp);
    if(d3>=0 && d4<=d3)return {0,1,0};
    float vc=d1*d4-d3*d2;
    if(vc<=0 && d1>=0 && d3<=0 && d1>d3){
        float t=d1/(d1-d3); return {1-t,t,0};
    }
    V cp=p-c;
    float d5=dot(ab,cp), d6=dot(ac,cp);
    if(d6>=0 && d5<=d6)return {0,0,1};
    float vb=d5*d2-d1*d6;
    if(vb<=0 && d2>=0 && d6<=0 && d2>d6){
        float t=d2/(d2-d6); return {1-t,0,t};
    }
    float va=d3*d6-d5*d4, s=d4-d3, t=d5-d6;
    if(va<=0 && s>=0 && t>=0 && s+t>0){
        float w=s/(s+t); return {0,1-w,w};
    }
    float inv=1/std::max(1e-20f,va+vb+vc);
    return {va*inv,vb*inv,vc*inv};
}
struct Bounds {
    V lo{1e20f,1e20f,1e20f},hi{-1e20f,-1e20f,-1e20f};
    void add(V p){
        lo={std::min(p.x,lo.x),std::min(p.y,lo.y),std::min(p.z,lo.z)};
        hi={std::max(p.x,hi.x),std::max(p.y,hi.y),std::max(p.z,hi.z)};
    }
    float distance2(V p) const{
        V a=p-hi,b=lo-p;
        V d{std::max(0.f,std::max(a.x,b.x)),std::max(0.f,std::max(a.y,b.y)),std::max(0.f,std::max(a.z,b.z))};
        return dot(d,d);
    }
};
struct Node {
    Bounds box;
    int first,last,left=-1,right=-1;
    float low=1e20f,high=-1e20f;
};
struct Hit {
    float d2=radius*radius;
    V delta{},w{};
    Tri tri{};
};

struct Garment {
    vector<Tri> tris;
    vector<float> zone,end;
    vector<float> freeSleeve;
    vector<Node> tree;
    std::array<int,6> roots;
    // Exact graph neighbourhood only at zone boundaries. Do not treat
    // a continuous surface through a thumb gusset as two separate layers.
    vector<vector<std::pair<Id,int>>> near;
    void cuffs(const vector<V>& sew){
        std::array<float,6> lengths{};
        for(Id i=0;i<zone.size();++i)if(zone[i]){
            auto& len=lengths[int(zone[i])]; len=std::max(len,end[i]+sew[i].z);
        }
        for(Id i=0;i<zone.size();++i)if(zone[i]){
            // end is interpolated with zero at the common palm, so the first
            // few rings would otherwise look like a second fingertip.
            end[i]=lengths[int(zone[i])]-sew[i].z;
            freeSleeve[i]=zone[i]==1?ramp(21,27,sew[i].z):ramp(3,6,sew[i].z);
        }
    }
    void seams(){
        vector<vector<Id>> edges(zone.size());
        vector<Id> boundary;
        for(auto t:tris)for(auto edge:{std::pair{t.a,t.b},std::pair{t.b,t.c},std::pair{t.c,t.a}}){
            auto [i,j]=edge;
            edges[i].push_back(j); edges[j].push_back(i);
            if(zone[i]!=zone[j]){boundary.push_back(i); boundary.push_back(j);}
        }
        vector<int> stamp(zone.size(),-1),depth(zone.size());
        auto flood=[&](vector<Id>& q,int id){
            for(Id i:q){stamp[i]=id; depth[i]=0;}
            for(size_t k=0;k<q.size();k++){
                Id i=q[k];
                if(depth[i]>=10)break;
                for(Id j:edges[i])if(stamp[j]!=id){
                    stamp[j]=id; depth[j]=depth[i]+1; q.push_back(j);
                }
            }
        };
        flood(boundary,-2);
        near.resize(zone.size());
        vector<Id> q;
        for(Id i:boundary){
            if(!near[i].empty())continue;
            q.assign(1,i); flood(q,int(i));
            for(Id j:q)near[i].push_back({j,depth[j]});
            std::sort(near[i].begin(),near[i].end());
        }
    }
    int hops(Id i,Id j) const{
        auto& s=near[i];
        auto it=std::lower_bound(s.begin(),s.end(),std::pair{j,0});
        return it!=s.end() && it->first==j?it->second:11;
    }
    int build(int first,int last,const vector<V>& p){
        if(first==last)return -1;
        int id=int(tree.size());
        tree.push_back({{},first,last});
        auto center=[&](Tri t){return (p[t.a]+p[t.b]+p[t.c])*(1.f/3);};
        Bounds b;
        for(int i=first;i<last;i++){
            Tri t=tris[i]; b.add(center(t));
            for(Id k:{t.a,t.b,t.c}){
                tree[id].low=std::min(tree[id].low,end[k]);
                tree[id].high=std::max(tree[id].high,end[k]);
            }
        }
        if(last-first>6){
            V w=b.hi-b.lo; int axis=w.x>w.y?0:1;
            if(w.z>w.at(axis))axis=2;
            int m=(first+last)/2;
            std::nth_element(tris.begin()+first,tris.begin()+m,tris.begin()+last,
                [&](Tri a,Tri b){return center(a).at(axis)<center(b).at(axis);});
            int left=build(first,m,p),right=build(m,last,p);
            tree[id].left=left; tree[id].right=right;
        }
        return id;
    }
    void prepare(const vector<V>& p){
        seams();
        auto part=[&](Tri t){return zone[t.a]==zone[t.b] || zone[t.a]==zone[t.c]?zone[t.a]:zone[t.b];};
        int offset=0;
        for(int z=0;z<6;z++){
            int stop=int(std::partition(tris.begin()+offset,tris.end(),[&](Tri t){return part(t)==z;})-tris.begin());
            roots[z]=build(offset,stop,p); offset=stop;
        }
    }
};

struct Frame {
    const Garment& g;
    vector<Node> tree=g.tree;
    vector<V> p=vector<V>(g.zone.size()), n=p;
    void refit(){
        for(auto it=tree.rbegin();it!=tree.rend();++it){
            Bounds b;
            if(it->left>=0){
                b=tree[it->left].box;
                b.add(tree[it->right].box.lo); b.add(tree[it->right].box.hi);
            }else for(int i=it->first;i<it->last;i++){
                Tri t=g.tris[i]; b.add(p[t.a]); b.add(p[t.b]); b.add(p[t.c]);
            }
            it->box=b;
        }
    }
    void search(int id,V x,float along,Hit& hit) const{
        auto& node=tree[id];
        if(node.low>along-localSpan && node.high<along+localSpan)return;
        if(node.left>=0){
            int a=node.left,b=node.right;
            float da=tree[a].box.distance2(x),db=tree[b].box.distance2(x);
            if(da>db){std::swap(a,b);std::swap(da,db);}
            if(da<hit.d2)search(a,x,along,hit);
            if(db<hit.d2)search(b,x,along,hit);
        }else for(int j=node.first;j<node.last;j++){
            Tri t=g.tris[j];
            if(along<1e19f && std::abs(g.end[t.a]-along)<localSpan &&
               std::abs(g.end[t.b]-along)<localSpan && std::abs(g.end[t.c]-along)<localSpan)continue;
            V a=p[t.a],b=p[t.b],c=p[t.c],w=weights(x,a,b,c);
            V v=(x-a)-(b-a)*w.y-(c-a)*w.z;
            float d2=dot(v,v);
            if(d2<hit.d2)hit={d2,v,w,t};
        }
    }
    float limit(Id i) const{
        float result=freeLimit;
        if(!g.freeSleeve[i])return result;
        // Only the distal links can come back onto the palm. The remaining
        // links meet it continuously at the web or the base of the thumb.
        const auto palmWeight=[](float end){return 1-ramp(34,39,end);};
        for(int z=0;z<6;z++){
            bool same=z==g.zone[i];
            int root=g.roots[z];
            if((same && !z) || root<0 || tree[root].box.distance2(p[i])>=radius*radius)continue;
            if(!z && g.end[i]>=39)continue;
            Hit hit;
            search(root,p[i],same?g.end[i]:1e20f,hit);
            if(hit.d2>=radius*radius)continue;
            auto [a,b,c]=hit.tri;
            auto [u,v,w]=hit.w;
            V normal=unit(n[a]*u+n[b]*v+n[c]*w);
            float opposed=-dot(n[i],normal);
            if(opposed<=.04f)continue;
            float gap=dot(hit.delta,normal);
            // A glancing closest point at a partition edge is not a contact.
            // Fade it and near neighbours out, instead of switching on impact.
            float weight=ramp(.04f,.42f,opposed)*ramp(.5f,.87f,
                std::sqrt((gap*gap+.0025f)/(hit.d2+.0025f)));
            if(!z)weight*=palmWeight(g.end[i]);
            if(!g.zone[i])weight*=palmWeight(g.end[a]*u+g.end[b]*v+g.end[c]*w);
            if(z)weight*=ramp(.05f,.95f,g.freeSleeve[a]*u*(g.zone[a]==z)
                +g.freeSleeve[b]*v*(g.zone[b]==z)+g.freeSleeve[c]*w*(g.zone[c]==z));
            weight*=g.freeSleeve[i];
            // Deep, negative, through-volume samples are the far side of a
            // link, beyond the range of the shallow shell correction.
            weight*=ramp(-7,-4,gap);
            if(!g.near[i].empty())weight*=ramp(5,11,u*g.hops(i,a)+v*g.hops(i,b)+w*g.hops(i,c));
            // Two normal offsets d must keep gap - (1+opposed)*d >= clearance.
            float d=(gap-clearance)/(1+opposed);
            result=std::min(result,freeLimit+weight*(d-freeLimit));
        }
        return result;
    }
};

template<class T> vector<T> readFile(const std::string& file,size_t count=0){
    std::ifstream in(dir+file,std::ios::binary|std::ios::ate);
    if(!in || in.tellg()<=0 || size_t(in.tellg())%sizeof(T))throw std::runtime_error("Bad input "+file);
    size_t size=size_t(in.tellg())/sizeof(T);
    if(!count)count=size;
    if(size<count)throw std::runtime_error("Truncated "+file);
    vector<T> data(count); in.seekg(0);
    if(!in.read(reinterpret_cast<char*>(data.data()),count*sizeof(T)))throw std::runtime_error("Read failed "+file);
    return data;
}

int main(int argc,char** argv) try {
    Garment g;
    g.zone=readFile<float>("zone.f32");
    g.end=readFile<float>("end.f32");
    g.tris=readFile<Tri>("tri.u32");
    const size_t nv=g.zone.size(),bytes=nv*sizeof(V);
    for(auto t:g.tris)if(std::max({t.a,t.b,t.c})>=nv)throw std::runtime_error("Bad triangle");
    for(float z:g.zone)if(!(z>=0 && z<=5 && z==std::round(z)))throw std::runtime_error("Bad zone");
    std::ifstream skin(dir+"skin.f32",std::ios::binary|std::ios::ate),normal(dir+"normal.f32",std::ios::binary|std::ios::ate);
    if(g.end.size()!=nv || !skin || !normal || skin.tellg()!=normal.tellg() ||
       skin.tellg()<=0 || size_t(skin.tellg())%bytes)throw std::runtime_error("Frame dimensions disagree");
    int frames=int(size_t(skin.tellg())/bytes);
    int threads=argc>1?std::clamp(std::stoi(argv[1]),1,4):3;
    int first=argc>2?std::stoi(argv[2]):0,count=argc>3?std::stoi(argv[3]):frames-first;
    if(first<0 || count<=0 || first>frames-count)throw std::runtime_error("Frame range invalid");
    g.freeSleeve.assign(nv,1);
    if(std::ifstream(dir+"sew.f32"))g.cuffs(readFile<V>("sew.f32",nv));
    g.prepare(readFile<V>("skin.f32",nv));
    vector<float> limits(nv*count);
    std::atomic<int> next{0};
    std::atomic<bool> failed{false};
    auto run=[&]{
        Frame frame{g};
        std::ifstream pos(dir+"skin.f32",std::ios::binary),nor(dir+"normal.f32",std::ios::binary);
        for(int k=next++;k<count;k=next++){
            pos.seekg((first+k)*bytes).read(reinterpret_cast<char*>(frame.p.data()),bytes);
            nor.seekg((first+k)*bytes).read(reinterpret_cast<char*>(frame.n.data()),bytes);
            if(!pos || !nor){failed=true;return;}
            frame.refit();
            for(Id i=0;i<nv;i++)limits[nv*k+i]=frame.limit(i);
        }
    };
    vector<std::thread> workers;
    for(int i=0;i<std::min(count,threads);i++)workers.emplace_back(run);
    for(auto& t:workers)t.join();
    if(failed)throw std::runtime_error("Frame read failed");
    auto low=std::min_element(limits.begin(),limits.end());
    size_t offset=low-limits.begin();
    std::cout<<count<<" frames x "<<nv<<" vertices, minimum "<<*low<<" mm at frame "
             <<first+offset/nv<<", vertex "<<offset%nv<<", zone "<<g.zone[offset%nv]
             <<", negative samples "<<std::count_if(limits.begin(),limits.end(),[](float x){return x<0;})<<"\n";
    if(argc<=2){
        std::string tmp=dir+"limit.f32.tmp";
        std::ofstream out(tmp,std::ios::binary);
        out.write(reinterpret_cast<char*>(limits.data()),limits.size()*sizeof(float));
        out.close();
        if(!out || std::rename(tmp.c_str(),(dir+"limit.f32").c_str()))throw std::runtime_error("Cannot publish limit.f32");
    }
    return 0;
}catch(const std::exception& e){
    std::cerr<<e.what()<<"\n"; return 1;
}
