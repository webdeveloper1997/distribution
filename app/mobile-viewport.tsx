'use client';
import {useEffect} from 'react';
// One shared listener keeps ordinary dialogs inside the visible keyboard area.
// Sale/product wizards retain their own step-specific viewport behavior.
export default function MobileViewport(){
 useEffect(()=>{const root=document.documentElement,visual=window.visualViewport;let frame=0;
  const measure=()=>{frame=0;root.style.setProperty('--mobile-view-height',`${visual?.height??window.innerHeight}px`);root.style.setProperty('--mobile-view-top',`${visual?.offsetTop??0}px`);const target=document.activeElement,editing=target instanceof HTMLInputElement||target instanceof HTMLTextAreaElement;root.toggleAttribute('data-soft-keyboard',!!visual&&visual.scale===1&&window.innerHeight-visual.height>120&&editing);};
  const update=()=>{if(!frame)frame=requestAnimationFrame(measure);};measure();visual?.addEventListener('resize',update);visual?.addEventListener('scroll',update);window.addEventListener('resize',update);document.addEventListener('focusin',update);document.addEventListener('focusout',update);
  return()=>{cancelAnimationFrame(frame);visual?.removeEventListener('resize',update);visual?.removeEventListener('scroll',update);window.removeEventListener('resize',update);document.removeEventListener('focusin',update);document.removeEventListener('focusout',update);root.style.removeProperty('--mobile-view-height');root.style.removeProperty('--mobile-view-top');root.removeAttribute('data-soft-keyboard');};
 },[]);return null;
}
