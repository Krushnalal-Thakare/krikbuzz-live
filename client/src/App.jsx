import React, { useState } from "react";
import Welcome from "./Welcome";
import Dashboard from "./Dashboard";

export default function App() {
  const [page, setPage] = useState("welcome");
  const [openLogin, setOpenLogin] = useState(false);

  const enterDashboard = () => {
    setPage("dashboard");
    setOpenLogin(false);
  };

  const enterLogin = () => {
    setPage("dashboard");
    setOpenLogin(true);
  };

  if (page === "welcome") {
    return (
      <Welcome
  onEnter={() => {
    setOpenLogin(false);
    setPage("dashboard");
  }}
  onLogin={() => {
    setOpenLogin(true);
    setPage("dashboard");
  }}
/>
    );
  }

  return (
    <Dashboard
      initialShowLogin={openLogin}
    />
  );
}