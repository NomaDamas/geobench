import { Route, Routes } from "react-router-dom";

import { Shell } from "./components/Shell";
import { Compare } from "./pages/Compare";
import { Overview } from "./pages/Overview";
import { RunDetail } from "./pages/RunDetail";
import { Trend } from "./pages/Trend";

export function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<Overview />} />
        <Route path="/trend" element={<Trend />} />
        <Route path="/run/:runId" element={<RunDetail />} />
        <Route path="/compare" element={<Compare />} />
      </Route>
    </Routes>
  );
}
