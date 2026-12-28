import React from "react";
import { Sheet, Tiles, toast, useRecords } from "home";
import { KINDS, kindOf, type P } from "./road";
export function ReportSheet({ at, onClose }: { at: P | null; onClose: () => void }) {
  const places = useRecords("place");
  return <Sheet open={!!at} title="What is happening?" onClose={onClose}><Tiles options={KINDS} onPick={async (kind) => { await places.create({ name: kindOf(kind).label, kind, lat: at!.lat, lng: at!.lng, still: 0, gone: 0 }); toast("Thank you. Everyone here can see it now"); onClose(); }} /></Sheet>;
}
