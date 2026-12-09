'use client';
import {useEffect,useState} from 'react';
export function useKeyboardViewport(){
 const [viewport,setViewport]=useState<{height:number;top:number}>();
 useEffect(()=>{
  const visual=window.visualViewport;let frame=0;
  const read=()=>{const current=window.visualViewport,height=current?.height??window.innerHeight,top=current?.offsetTop??0;setViewport(previous=>previous?.height===height&&previous.top===top?previous:{height,top});};
  // Android keyboards and browser resizes can announce their size before the
  // visual viewport has settled. Read again before the next paint.
  const update=()=>{read();cancelAnimationFrame(frame);frame=requestAnimationFrame(read);};
  update();window.addEventListener('resize',update);visual?.addEventListener('resize',update);visual?.addEventListener('scroll',update);
  return()=>{cancelAnimationFrame(frame);window.removeEventListener('resize',update);visual?.removeEventListener('resize',update);visual?.removeEventListener('scroll',update);};
 },[]);
 return viewport;
}
