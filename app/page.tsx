import Dashboard from "./dashboard";
import { localDay } from "../lib/finance";
export const dynamic="force-dynamic";
export default function Home(){return <Dashboard today={localDay()}/>;}
