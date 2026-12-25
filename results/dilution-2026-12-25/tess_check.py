import numpy as np, glob
from astropy.io import fits
rng=np.random.default_rng(0)
# published TRES orbit (El-Badry+ 2026 Table 6), T relative to JD 2457389
P2,e,w=32.1515,.0218,np.radians(165.9); nu=np.pi/2-w; E=2*np.arctan(np.sqrt((1-e)/(1+e))*np.tan(nu/2))
t2=2457389+6.26+P2/2/np.pi*(E-e*np.sin(E))
print('TRES T0',t2, '-> n+92', t2+92*P2, ' ours',2457935.592+75*32.1442)
W=float(__import__('sys').argv[1]) if len(__import__('sys').argv)>1 else .31
def load(f):
    d=fits.open(f)[1].data; t=np.array(d['TIME'],float); n=d.columns.names
    if 'PDCSAP_FLUX' in n: 
        out={'SPOC-SAP':d['SAP_FLUX'],'SPOC-PDC':d['PDCSAP_FLUX']}; q=d['QUALITY']==0
    elif 'SAP_FLUX' in n: out={'QLP-SAP':d['SAP_FLUX'],**({'QLP-SYSRM':d['SYS_RM_FLUX']} if 'SYS_RM_FLUX' in n else {})}; q=(d['QUALITY']&0b1111111111111)==0
    elif 'FLUX' in n: out={'TARS':d['FLUX']}; q=np.ones(len(t),bool)
    else: return {}
    r={}
    for k,x in out.items():
        x=np.array(x,float); ok=np.isfinite(t)&np.isfinite(x)&q; a,b=t[ok],x[ok]/np.nanmedian(x[ok])
        edges=np.arange(a.min(),a.max()+.0208,.0208333); idx=np.digitize(a,edges); tb=[];fb=[]
        for i in np.unique(idx):
            m=idx==i
            if m.sum()>0: tb.append(a[m].mean()); fb.append(np.median(b[m]))
        r[k]=(np.array(tb),np.array(fb)*1e6)
    return r
def depth(t,f,tc,w=W,half=.9,deg=2):
    m=abs(t-tc)<half
    seg=t[m]-tc; y=f[m]; inn=abs(seg)<w/2
    if inn.sum()<6 or (seg<-w/2).sum()<8 or (seg>w/2).sum()<8: return np.nan
    A=np.column_stack([inn.astype(float),*(seg**k for k in range(deg+1))])
    for _ in range(3):
        c,*_=np.linalg.lstsq(A,y,rcond=None); r=y-A@c; g=abs(r)<4*1.4826*np.median(abs(r-np.median(r)))
        if g.all(): break
        A,y=A[g],y[g]
    return c[0]
for s in ('0021','0048','0075'):
    for f in sorted(glob.glob(f'tess/*s{s}*')):
        if 'cdips' in f: continue
        for k,(t,x) in load(f).items():
            grid=np.arange(t.min(),t.max(),.05); d=np.array([depth(t,x,c) for c in grid]); ok=np.isfinite(d)
            sig=1.4826*np.nanmedian(abs(d-np.nanmedian(d)))
            line=f'S{s} {k:10s} N={ok.sum()} box-depth scatter MAD={sig:.0f} std={np.nanstd(d):.0f} ppm max={np.nanmax(d):.0f}@{grid[np.nanargmax(d)]:.2f}'
            if s=='0075': line+=' | '+' '.join(f'{c:.2f}:{depth(t,x,c):.0f}' for c in np.arange(3346.2,3346.95,.1))
            print(line)
