// エントリポイント: 認証状態の確認と画面切り替え(チャット / タスク / ナレッジ)
import { setUnauthorizedHandler } from "./api";
import { must } from "./dom";
import { refreshKnowledge } from "./knowledgeState";
import { initChatView } from "./views/chat";
import { initKnowledgeView, type KnowledgeView } from "./views/knowledge";
import { initLoginView } from "./views/login";
import { initTasksView, type TasksView } from "./views/tasks";

type ViewName = "chat" | "tasks" | "knowledge";

const shell = must<HTMLDivElement>("shell");
const sections: Record<ViewName, HTMLElement> = {
  chat: must("view-chat"),
  tasks: must("view-tasks"),
  knowledge: must("view-knowledge"),
};

let initialized = false;
let currentView: ViewName = "chat";
let tasksView: TasksView | null = null;
let knowledgeView: KnowledgeView | null = null;

const login = initLoginView(() => {
  void enterApp();
});

// どの API 呼び出しでも 401 が返ったらログイン画面へ戻す
setUnauthorizedHandler(showLogin);

function showLogin(): void {
  shell.hidden = true;
  tasksView?.onHide();
  login.show();
}

async function enterApp(): Promise<void> {
  login.hide();
  shell.hidden = false;
  if (!initialized) {
    initialized = true;
    try {
      await refreshKnowledge();
    } catch {
      // 取得に失敗しても画面は表示する(ナレッジ一覧は空のまま)
    }
    initChatView();
    tasksView = initTasksView();
    knowledgeView = initKnowledgeView();
    wireNav();
  }
  switchView(currentView);
}

function wireNav(): void {
  must("app-nav").addEventListener("click", (ev) => {
    const tab = (ev.target as HTMLElement).closest<HTMLElement>(".nav-tab");
    const view = tab?.dataset.view as ViewName | undefined;
    if (view) switchView(view);
  });
}

function switchView(view: ViewName): void {
  if (currentView === "tasks" && view !== "tasks") tasksView?.onHide();
  currentView = view;
  for (const [name, section] of Object.entries(sections)) {
    section.hidden = name !== view;
  }
  for (const tab of document.querySelectorAll<HTMLElement>(".nav-tab")) {
    tab.classList.toggle("active", tab.dataset.view === view);
  }
  if (view === "tasks") tasksView?.onShow();
  if (view === "knowledge") knowledgeView?.onShow();
}

// 起動: 認証状態を確認して画面を出し分ける
void (async () => {
  try {
    const res = await fetch("/api/auth/check");
    if (res.ok) {
      await enterApp();
    } else {
      showLogin();
    }
  } catch {
    showLogin();
  }
})();
