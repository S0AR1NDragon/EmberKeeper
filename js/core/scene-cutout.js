// Удаление связанной области похожего цвета. Работает с копией пикселей без сети.
export function removeConnectedColor(data, width, height, x, y, tolerance = 35) {
  x=Math.floor(x); y=Math.floor(y);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width<1 || height<1 || data.length!==width*height*4 || x<0 || y<0 || x>=width || y>=height) return 0;
  tolerance=Math.max(0,Math.min(255,Number(tolerance)||0));
  const start=y*width+x, pos=start*4, r=data[pos],g=data[pos+1],b=data[pos+2];
  const visited=new Uint8Array(width*height), queue=new Int32Array(width*height);let head=0,tail=0,count=0;
  queue[tail++]=start; visited[start]=1;
  while(head<tail){const i=queue[head++],p=i*4;
    if (!data[p+3] || Math.max(Math.abs(data[p]-r),Math.abs(data[p+1]-g),Math.abs(data[p+2]-b))>tolerance) continue;
    data[p+3]=0;count++;
    const cx=i%width,cy=Math.floor(i/width);
    for(const n of [cx>0?i-1:-1,cx+1<width?i+1:-1,cy>0?i-width:-1,cy+1<height?i+width:-1]) if(n>=0&&!visited[n]){visited[n]=1;queue[tail++]=n;}
  }
  return count;
}
