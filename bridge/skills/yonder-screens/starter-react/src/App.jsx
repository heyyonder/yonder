// An own screen of Yonder in React. It has each part that a screen must have (the skill yonder-screens): ready(), the
// tabs Tasks, Done and Closed, the project switcher, the approval cards, the call button, and a way to the Settings.
// The menu of each agent is a Menu of Base UI. Change it as you like, and keep these parts.
import { Menu } from "@base-ui/react/menu";
import { useEffect, useState } from "react";

const y = window.yonder;

export default function App() {
  const [tab, setTab] = useState("run");
  const [open, setOpen] = useState([]);
  const [closed, setClosed] = useState([]);
  const [project, setProject] = useState({ path: "*" });
  const [approvals, setApprovals] = useState([]);
  const [call, setCall] = useState({ phase: "idle" });

  useEffect(() => {
    const load = async () => (setOpen(await y.mice.list()), setApprovals(await y.approvals.list()));
    Promise.all([load(), y.projects.current().then(setProject), y.call.state().then(setCall)]).then(() => y.ready());
    // An approval that comes or goes also fires the event of the agents.
    const offs = [y.mice.on((list) => (setOpen(list), y.approvals.list().then(setApprovals))), y.projects.on(setProject), y.call.on(setCall)];
    return () => offs.forEach((off) => off?.());
  }, []);

  const w = y.word;
  const tabs = [["run", w.Many], ["done", "Done"], ["closed", "Closed"]];
  const inProject = (m) => project.path === "*" || m.project === project.name;
  const rows = (tab === "closed" ? closed : open.filter((m) => (tab === "run" ? m.status === "running" : m.status !== "running"))).filter(inProject);
  const pick = async (id) => (setTab(id), id === "closed" && setClosed(await y.mice.closed()));

  return (
    <div className="y-page">
      <header className="y-bar">
        <y-projects></y-projects>
        <span style={{ flex: 1 }} />
        {call.available !== false && (
          <button className={`y-button ${call.phase === "live" ? "y-live" : "y-primary"}`} onClick={() => (call.phase === "idle" ? y.call.start() : y.call.end())}>
            {call.phase === "idle" ? "Call" : "End"}
          </button>
        )}
        <button className="y-round" aria-label="Settings" onClick={() => y.settings.open()} dangerouslySetInnerHTML={{ __html: y.icon("settings") }} />
      </header>
      <main className="y-scroll">
        {approvals.map((a) => (
          <div key={a.id} className="approval">
            <strong>{a.title}</strong>
            {(a.rows ?? []).map((r, i) => (
              <div key={i} className="y-sub">{typeof r === "string" ? r : JSON.stringify(r)}</div>
            ))}
            <div className="approval-actions">
              <button className="y-button y-primary" onClick={() => y.approvals.answer(a.id, true)}>Allow</button>
              <button className="y-button" onClick={() => y.approvals.answer(a.id, false)}>Deny</button>
            </div>
          </div>
        ))}
        <ul className="y-list">
          {rows.map((m) => (
            <li key={m.id}>
              <Menu.Root>
                <Menu.Trigger className={`y-row y-${m.attention ? "need" : m.status}`}>
                  <span className="y-num">{m.label}</span>
                  <span className="y-name">{m.name}</span>
                  <span className="y-sub">{m.next || m.activity || m.summary}</span>
                </Menu.Trigger>
                <Menu.Portal>
                  <Menu.Positioner sideOffset={4}>
                    <Menu.Popup className="menu">
                      {m.status === "running" && <Menu.Item className="menu-item" onClick={() => y.mice.stop(m.id)}>Stop</Menu.Item>}
                      {tab !== "closed" && <Menu.Item className="menu-item" onClick={() => y.mice.done(m.id)}>Done</Menu.Item>}
                      {tab !== "closed" && <Menu.Item className="menu-item" onClick={() => y.mice.close(m.id)}>Close</Menu.Item>}
                    </Menu.Popup>
                  </Menu.Positioner>
                </Menu.Portal>
              </Menu.Root>
            </li>
          ))}
        </ul>
      </main>
      <nav className="y-tabs">
        {tabs.map(([id, label]) => (
          <button key={id} className="y-tab" aria-selected={id === tab} onClick={() => pick(id)}>
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}
