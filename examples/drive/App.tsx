import React from "react";
import { AppShell } from "home";
import { TripProvider } from "./lib/trip";
import MapScreen from "./screens/MapScreen";
import Search from "./screens/Search";
import Routes from "./screens/Routes";
import Drive from "./screens/Drive";
import Reports from "./screens/Reports";
import Places from "./screens/Places";
import Trips from "./screens/Trips";

export default function App() {
  return (
    <TripProvider>
      <AppShell name="Roadmate" icon="navigation" theme={{ accent: "#0e7c86", mode: "auto", corners: "round", font: "rounded" }} pages={[
        { path: "/", title: "Map", icon: "map", page: MapScreen },
        { path: "/reports", title: "Reports", icon: "triangle-alert", page: Reports },
        { path: "/places", title: "Places", icon: "star", page: Places },
        { path: "/trips", title: "Trips", icon: "route", page: Trips },
        { path: "/search", title: "Where to", page: Search, nav: false },
        { path: "/routes", title: "Choose a route", page: Routes, nav: false },
        { path: "/drive", title: "Drive", page: Drive, nav: false },
      ]} />
    </TripProvider>
  );
}
