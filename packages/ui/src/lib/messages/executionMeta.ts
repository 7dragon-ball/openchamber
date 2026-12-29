export const MULTIRUN_EXECUTION_FORK_PROMPT_META_TEXT =
    "This message bellow comes from an AI agent in another session. I want you to act according to its content: " +
    "if it is an implementation plan, your task is to implement that plan; " +
    "if it is a conclusion or summary, your task is to verify it, explain whether you agree or disagree, and correct it if needed; " +
    "if it is a bug description, find the root cause and fix it. " +
    "Proceed with actions right away based on your understanding of the task. " +
    "Here is the content of the message: ";

export const EXECUTION_FORK_DEFAULT_INSTRUCTIONS =
    "I want you to respond according to the content of message I share: " +
    "if it is an implementation plan, your task is to implement that plan; " +
    "if it is a conclusion or summary, your task is to verify it, explain whether you agree or disagree, and correct it if needed. " +
    "Always clearly state what you understand your task to be, and wait for the user's approval of your conclusions before taking any further actions.";

export const EXECUTION_FORK_GOAL_INSTRUCTIONS =
    "The message I share is an assignment handed over from another AI agent. Extract the concrete task from it and start executing immediately: " +
    "if it is an implementation plan, implement that plan; " +
    "if it is a conclusion or summary, verify it against the actual current state of the code and correct it if needed; " +
    "if it is a bug description, find the root cause and fix it. " +
    "Do not stop at restating your understanding and do not wait for approval — keep working until the task is verifiably complete.";

const EXECUTION_FORK_DEFAULT_INSTRUCTIONS_ZH =
    "请根据我分享的消息内容来处理：" +
    "如果它是一份实施计划，你的任务就是执行这份计划；" +
    "如果它是结论或总结，你的任务是核对其是否正确，说明你同意还是不同意，必要时予以修正。" +
    "请先明确说明你理解的任务是什么，并在得到我对结论的确认后再进行后续操作。";

const EXECUTION_FORK_GOAL_INSTRUCTIONS_ZH =
    "我分享的消息是从另一个 AI 智能体交接过来的任务。请从中提取具体任务并立即开始执行：" +
    "如果它是实施计划，就执行这份计划；" +
    "如果它是结论或总结，结合代码当前的真实状态进行核对，必要时修正；" +
    "如果它是缺陷描述，定位根因并修复。" +
    "不要停留在复述你的理解，也不要等待确认，持续工作直到任务可验证地完成。";

const EXECUTION_FORK_DEFAULT_INSTRUCTIONS_ZH_TW =
    "請根據我分享的訊息內容來處理：" +
    "如果它是一份實作計畫，你的任務就是執行這份計畫；" +
    "如果它是結論或總結，你的任務是核對它是否正確，說明你同意還是不同意，必要時予以修正。" +
    "請先明確說明你理解的任務是什麼，並在得到我對結論的確認後再進行後續操作。";

const EXECUTION_FORK_GOAL_INSTRUCTIONS_ZH_TW =
    "我分享的訊息是從另一個 AI 代理交接過來的任務。請從中擷取具體任務並立即開始執行：" +
    "如果它是實作計畫，就執行這份計畫；" +
    "如果它是結論或總結，結合程式碼目前的真實狀態進行核對，必要時修正；" +
    "如果它是缺陷描述，定位根因並修復。" +
    "不要停留在複述你的理解，也不要等待確認，持續工作直到任務可驗證地完成。";

export const executionForkInstructionsForLocale = (locale: string) => {
    if (locale === 'zh-CN') return { default: EXECUTION_FORK_DEFAULT_INSTRUCTIONS_ZH, goal: EXECUTION_FORK_GOAL_INSTRUCTIONS_ZH };
    if (locale === 'zh-TW') return { default: EXECUTION_FORK_DEFAULT_INSTRUCTIONS_ZH_TW, goal: EXECUTION_FORK_GOAL_INSTRUCTIONS_ZH_TW };
    return { default: EXECUTION_FORK_DEFAULT_INSTRUCTIONS, goal: EXECUTION_FORK_GOAL_INSTRUCTIONS };
};

const EXECUTION_FORK_CONTENT_PREFACE =
    "This message below comes from an AI agent in another session. Here is the content of the message:";

export const composeForkSessionMessage = (instructions: string, assistantContent: string): string =>
    `${instructions.trim()}\n\n${EXECUTION_FORK_CONTENT_PREFACE}\n${assistantContent}`;
