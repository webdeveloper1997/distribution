import type { Metadata, Viewport } from 'next';
import './globals.css';
import MobileViewport from './mobile-viewport';
export const metadata: Metadata = {title:'Chaudhary Traders',applicationName:'Chaudhary Traders',description:'Retailer accounts, credit and recoveries for Chaudhary Traders',manifest:'/manifest.webmanifest',icons:{icon:'/icon.svg',apple:'/apple-touch-icon.png'},appleWebApp:{capable:true,statusBarStyle:'default',title:'Chaudhary Traders'}};
export const viewport: Viewport = {width:'device-width',initialScale:1,maximumScale:5,themeColor:'#123f35',interactiveWidget:'resizes-content'};
export default function RootLayout({children}:{children:React.ReactNode}) {return <html lang="en"><body><MobileViewport/>{children}</body></html>;}
