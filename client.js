window.__ModuleLoader__.load({
  id: 'dsh-progress-notifications',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const NS = 'approvalSound';
    const PACKAGE = 'dsh-progress-notifications';
    const ROW_ID = 'approval-sound';
    const NOTIFICATION_PANEL_ID = 'progress-notifications';
    const KINDS = ['approval', 'question', 'done'];
    const SOUND_ENABLED_FIELDS = {
      approval: 'approvalSoundEnabled',
      question: 'questionSoundEnabled',
      done: 'doneSoundEnabled',
    };
    const STRONG_REMINDER_FIELDS = {
      approval: 'approvalStrongReminder',
      question: 'questionStrongReminder',
      done: 'doneStrongReminder',
    };
    const DURATION_FIELDS = {
      approval: 'approvalReminderDurationSeconds',
      question: 'questionReminderDurationSeconds',
      done: 'doneReminderDurationSeconds',
    };
    const DURATION_FIELD_SET = new Set(Object.values(DURATION_FIELDS));
    const CONFIG_FIELDS = [
      'enabled',
      'onlyWhenUnfocused',
      'quietHoursEnabled',
      'quietHoursStart',
      'quietHoursEnd',
      'approvalSoundEnabled',
      'approvalWindowsSound',
      'approvalStrongReminder',
      'approvalReminderDurationSeconds',
      'questionSoundEnabled',
      'questionWindowsSound',
      'questionStrongReminder',
      'questionReminderDurationSeconds',
      'doneSoundEnabled',
      'doneWindowsSound',
      'doneStrongReminder',
      'doneReminderDurationSeconds',
    ];
    // `workerIdleSeconds` is host-only: there is no setting control, but restoring
    // defaults resets every config field, so it is included there as well.
    const RESTORE_FIELDS = [...CONFIG_FIELDS, 'workerIdleSeconds'];
    const CONFIG_DEFAULTS = Object.freeze({
      enabled: true,
      onlyWhenUnfocused: false,
      quietHoursEnabled: false,
      quietHoursStart: '22:00',
      quietHoursEnd: '08:00',
      approvalSoundEnabled: true,
      approvalWindowsSound: 'Windows Unlock.wav',
      approvalStrongReminder: true,
      approvalReminderDurationSeconds: 60,
      questionSoundEnabled: true,
      questionWindowsSound: 'Windows Ringout.wav',
      questionStrongReminder: true,
      questionReminderDurationSeconds: 60,
      doneSoundEnabled: true,
      doneWindowsSound: 'tada.wav',
      doneStrongReminder: false,
      doneReminderDurationSeconds: 60,
      workerIdleSeconds: 180,
    });
    const SOUND_LABELS = {
      'Windows Unlock.wav': { en: 'Unlock', zh: '解锁' },
      'Windows Ringout.wav': { en: 'Ringout', zh: '响铃' },
      'Windows Notify System Generic.wav': { en: 'Notification (generic)', zh: '通知（系统通用）' },
      'Windows Notify.wav': { en: 'Notification', zh: '通知' },
      'Windows Notify Calendar.wav': { en: 'Calendar notification', zh: '日历通知' },
      'Windows Notify Email.wav': { en: 'Email notification', zh: '邮件通知' },
      'Windows Notify Messaging.wav': { en: 'Messaging notification', zh: '消息通知' },
      'Windows Ding.wav': { en: 'Windows Ding', zh: 'Windows 叮' },
      'Windows Exclamation.wav': { en: 'Exclamation', zh: '感叹' },
      'Windows Critical Stop.wav': { en: 'Critical stop', zh: '严重错误' },
      'Windows Error.wav': { en: 'Error', zh: '错误' },
      'Windows Message Nudge.wav': { en: 'Message nudge', zh: '消息提示' },
      'Windows Default.wav': { en: 'Windows default', zh: 'Windows 默认' },
      'Windows Foreground.wav': { en: 'Foreground', zh: '前台' },
      'Windows Background.wav': { en: 'Background', zh: '后台' },
      'Windows User Account Control.wav': { en: 'User account control', zh: '用户账户控制' },
      'chimes.wav': { en: 'Chimes', zh: '钟声' },
      'ding.wav': { en: 'Ding (legacy)', zh: 'Ding（旧版）' },
      'notify.wav': { en: 'Notify (legacy)', zh: '通知（旧版）' },
      'tada.wav': { en: 'Tada', zh: 'Tada' },
      'chord.wav': { en: 'Chord', zh: '和弦' },
    };
    const COMMON_SOUNDS = Object.keys(SOUND_LABELS);
    const GROUP_DEFS = [
      ['approval', 'pendingApproval'],
      ['question', 'pendingQuestion'],
      ['planReview', 'pendingPlanReview'],
      ['done', 'unreadCompletion'],
    ];
    let soundCatalogPromise;

    const en = {
      language: 'en',
      summary: 'Choose the Windows sounds for approvals, questions, and completion, with independent sound switches and strong reminders.',
      sectionLabel: 'Progress notification settings',
      settingsHeading: 'Progress notification settings',
      intro: 'Uses Windows built-in sounds. Each changed setting saves automatically.',
      scopeSummary: 'Automatic sounds only for approvals, questions or plan reviews, and truly completed main-conversation turns. Previews always work.',
      rulesTitle: 'Ringing rules',
      ringRule: 'Events are grouped in 350 ms bursts. Each kind of sound plays at most once per burst; approvals and questions take priority, and completions sound only when the burst has no approval or question — otherwise they are summarized in Notifications. Every played group completes at least one full playback, and sounds and previews never overlap. Subagent or background completion, auto-continuation rounds, errors, cancellations, auto-answered prompts, and other events stay silent. Automatic sounds also respect the master switch, the background-only option, quiet hours and each sound switch; previews ignore them.',
      loading: 'Loading configuration…',
      unavailable: 'Configuration is not available in this session.',
      readOnly: 'This profile is read-only, so settings cannot be saved. Previews still work.',
      approval: 'Approval sound',
      approvalHint: 'Plays when DSH asks you to approve a tool action.',
      question: 'Question sound',
      questionHint: 'Plays for questions and plan reviews.',
      done: 'Completion sound',
      doneHint: 'Plays when a main-conversation turn finishes.',
      preview: 'Preview',
      previewing: 'Previewing…',
      previewingNamed: 'Previewing {name}',
      previewNamed: 'Preview {name}',
      previewFailed: 'The preview could not be requested.',
      previewQueued: 'Preview queued. It will play after the current sound.',
      previewQueuedShort: 'Preview queued.',
      previewFailedShort: 'Preview failed. The selected sound may be unavailable.',
      reminder: 'Strong reminder',
      reminderSettings: 'Strong reminder settings',
      reminderHint: 'Every trigger completes its first full playback, even if new input or another trigger arrives. With a category\'s strong reminder on, later full playbacks repeat after a one-second gap until that category\'s ringing duration is reached; new keyboard or mouse activity while DSH is in front stops further repeats permanently. Previews play once and never repeat.',
      reminderDuration: 'Ringing duration (seconds)',
      reminderDurationHint: '10–600 seconds; the reminder stops when the time is up, after the guaranteed first full playback.',
      saving: 'Saving…',
      saved: 'Saved.',
      saveFailed: 'The settings could not be saved.',
      invalidDuration: 'Enter a whole number of seconds from 10 to 600.',
      restoreDefaults: 'Restore defaults',
      strongReminderFor: 'Strong reminder for {name}',
      commonSounds: 'Common sounds',
      otherSounds: 'Other Windows sounds',
      catalogUnavailable: 'Could not load the Windows sound list. Current selections are still available.',
      soundMissing: 'unavailable on this PC',
      notifications: 'Notifications',
      notificationsIntro: 'Sessions that need your attention, or have an unread completion.',
      pendingActions: 'Needs attention',
      pendingApproval: 'Pending approvals',
      pendingQuestion: 'Pending questions',
      pendingPlanReview: 'Pending plan reviews',
      unreadCompletion: 'Unread completions',
      noNotifications: 'No pending actions or unread completions.',
      openSession: 'Open',
      generalHeading: 'General',
      soundsTitle: 'Sound categories',
      enabled: 'Enable automatic sounds',
      enabledHint: 'Master switch for automatic approval, question, and completion sounds. Previews always work.',
      onlyWhenUnfocused: 'Only when DSH is in the background',
      onlyWhenUnfocusedHint: 'Skip automatic sounds while the DSH window is in front. Previews always play.',
      quietHours: 'Quiet hours',
      quietHoursStart: 'Quiet hours start',
      quietHoursEnd: 'Quiet hours end',
      quietHoursHint: 'Uses local time and may cross midnight. Automatic sounds are skipped during quiet hours; equal start and end times disable the window. Previews still play.',
      soundEnabled: 'Sound enabled',
      soundEnabledFor: 'Sound enabled for {name}',
      approvalDuration: 'Approval strong reminder duration (seconds)',
      approvalDurationHint: '10–600 seconds; used for repeated playbacks when the approval strong reminder is on.',
      questionDuration: 'Question strong reminder duration (seconds)',
      questionDurationHint: '10–600 seconds; used for repeated playbacks when the question strong reminder is on.',
      doneDuration: 'Completion strong reminder duration (seconds)',
      doneDurationHint: '10–600 seconds; used for repeated playbacks when the completion strong reminder is on.',
      searchSounds: 'Search local sounds',
      searchSoundsFor: 'Search {name}',
      noMatchingSounds: 'No matching sounds. The current selection is kept.',
      markAllRead: 'Mark all read',
      markVisibleRead: 'Mark {count} visible completions read',
      markAllReadNone: 'No unread completions in this view.',
      markingRead: 'Marking read…',
      markReadFailed: 'Could not mark the unread completions as read. Try again.',
      markedRead: 'Marked {count} unread completions as read.',
      markedReadVisible: 'Marked {count} visible completions as read.',
      activityNow: 'Active just now',
      activityMinutes: 'Active {count} min ago',
      activityHours: 'Active {count} h ago',
      activityDays: 'Active {count} d ago',
      allWorkspaces: 'All workspaces',
      ungroupedWorkspace: 'Ungrouped',
      workspaceFilter: 'Filter by workspace',
      badgeLabel: '{count} pending or unread',
      noNotificationsInFilter: 'No pending actions or unread completions in this workspace.',
    };

    const zh = {
      language: 'zh',
      summary: '选择 Windows 自带提示音，并分别设置分类开关与强提醒。',
      sectionLabel: '进度通知设置',
      settingsHeading: '进度通知设置',
      intro: '使用 Windows 自带提示音；每项修改自动保存。',
      scopeSummary: '仅在待审批、提问/计划评审，以及非子智能体对话回合真正完成时自动响铃；试听始终可用。',
      rulesTitle: '响铃规则',
      ringRule: '事件按 350 毫秒的短窗口聚合：同一类提示每组最多响一声；审批和提问优先，同一组里如果只有完成通知才响完成音，否则完成只计入通知列表。每个实际播放的组至少完整播放一次，提示音和试听按顺序播放、不会重叠。子智能体或后台完成、自动续跑中间轮、错误、中止、被自动回答的审批或提问及其他事件不响。自动响铃还受总开关、仅后台提醒、安静时段和分类开关控制；试听不受这些开关限制。',
      loading: '正在读取配置…',
      unavailable: '当前会话无法读取配置。',
      readOnly: '当前配置为只读，无法保存设置；仍可试听。',
      approval: '审批提示音',
      approvalHint: '出现工具审批提示时播放。',
      question: '提问提示音',
      questionHint: '提问或计划评审出现时播放。',
      done: '完成提示音',
      doneHint: '主对话回合完成时播放；子代理不响。',
      preview: '试听',
      previewing: '试听中…',
      previewingNamed: '正在试听{name}',
      previewNamed: '试听{name}',
      previewFailed: '试听请求失败。',
      previewQueued: '试听已加入队列，当前声音播完后会播放。',
      previewQueuedShort: '已加入试听队列。',
      previewFailedShort: '试听失败，所选音效可能不可用。',
      reminder: '强提醒',
      reminderSettings: '强提醒设置',
      reminderHint: '每次触发的首声一定会完整播放，即使期间出现新的输入或其他触发。开启某类提示音的强提醒后，后续播放会在每次完整播放后间隔 1 秒重复，直到该类设定的响铃时长；期间检测到新的键盘鼠标活动且 DSH 在最上层时，会永久停止后续重复。试听只播放一次，不会重复。',
      reminderDuration: '响铃时长（秒）',
      reminderDurationHint: '10–600 秒；设定时长到时后停止，但首声一定会完整播放。',
      saving: '保存中…',
      saved: '已保存。',
      saveFailed: '保存失败。',
      invalidDuration: '请输入 10–600 之间的整数秒数。',
      restoreDefaults: '恢复默认',
      strongReminderFor: '{name}的强提醒',
      commonSounds: '常用声音',
      otherSounds: '其他 Windows 声音',
      catalogUnavailable: '无法读取 Windows 声音列表，仍可选择当前已保存的声音。',
      soundMissing: '此电脑上不可用',
      notifications: '通知',
      notificationsIntro: '需要你处理的会话，以及未读的完成通知。',
      pendingActions: '待处理',
      pendingApproval: '待审批',
      pendingQuestion: '待回答',
      pendingPlanReview: '待计划评审',
      unreadCompletion: '已完成未读',
      noNotifications: '目前没有待处理或未读的通知。',
      openSession: '打开',
      generalHeading: '通用',
      soundsTitle: '分类提示音',
      enabled: '启用自动提示音',
      enabledHint: '审批、提问和完成自动提示音的总开关；关闭后仍可试听。',
      onlyWhenUnfocused: '仅在 DSH 不在前台时提醒',
      onlyWhenUnfocusedHint: 'DSH 窗口在前台时跳过自动响铃；试听始终播放。',
      quietHours: '安静时段',
      quietHoursStart: '安静时段开始',
      quietHoursEnd: '安静时段结束',
      quietHoursHint: '按本地时间计算，可跨午夜；安静时段内跳过自动响铃，开始与结束时间相同则不生效；试听仍会播放。',
      soundEnabled: '启用提示音',
      soundEnabledFor: '启用{name}',
      approvalDuration: '审批强提醒持续时长（秒）',
      approvalDurationHint: '10–600 秒；开启审批强提醒时用于后续重复播放。',
      questionDuration: '提问强提醒持续时长（秒）',
      questionDurationHint: '10–600 秒；开启提问强提醒时用于后续重复播放。',
      doneDuration: '完成强提醒持续时长（秒）',
      doneDurationHint: '10–600 秒；开启完成强提醒时用于后续重复播放。',
      searchSounds: '搜索本地提示音',
      searchSoundsFor: '搜索{name}',
      noMatchingSounds: '没有匹配的声音，已保留当前选择。',
      markAllRead: '全部标为已读',
      markVisibleRead: '将当前 {count} 项未读完成标为已读',
      markAllReadNone: '当前视图没有未读完成项。',
      markingRead: '正在标为已读…',
      markReadFailed: '未能将未读完成通知标为已读，请重试。',
      markedRead: '已将 {count} 项未读完成标为已读。',
      markedReadVisible: '已将当前筛选的 {count} 项未读完成标为已读。',
      activityNow: '刚刚活跃',
      activityMinutes: '{count} 分钟前活跃',
      activityHours: '{count} 小时前活跃',
      activityDays: '{count} 天前活跃',
      allWorkspaces: '全部工作区',
      ungroupedWorkspace: '未分组',
      workspaceFilter: '按工作区筛选',
      badgeLabel: '{count} 项待处理或未读',
      noNotificationsInFilter: '该工作区内没有待处理或未读的通知。',
    };

    const SETTINGS_CSS = `
      .asnd-root { box-sizing: border-box; display: flex; flex-direction: column; gap: 12px; width: 100%; max-width: 760px; min-width: 0; }
      .asnd-heading { margin: 0; font-size: 15px; font-weight: 600; line-height: 1.45; color: var(--dsw-alias-label-primary); }
      .asnd-intro { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
      .asnd-scope { margin: 2px 0 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
      .asnd-rules { margin: 0; padding: 8px 12px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 8px; }
      .asnd-rules > summary { cursor: pointer; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
      .asnd-rules[open] > summary { margin-bottom: 8px; color: var(--dsw-alias-label-primary); }
      .asnd-rules p { margin: 0 0 8px; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
      .asnd-rules p:last-child { margin-bottom: 0; }
      .asnd-sound-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(168px, 1fr)); gap: 12px; align-items: stretch; }
      .asnd-sound-card { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 12px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 10px; background: var(--dsw-alias-bg-layer-2); }
      .asnd-card-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
      .asnd-card-title { margin: 0; font-size: 13px; font-weight: 600; line-height: 1.5; color: var(--dsw-alias-label-primary); }
      .asnd-hint { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
      .asnd-kind-hint { min-height: 36px; }
      .asnd-select, .asnd-input { box-sizing: border-box; height: 34px; padding: 0 10px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); font: inherit; font-size: 13px; line-height: 1.5; color: var(--dsw-alias-label-primary); }
      .asnd-select { width: 100%; min-width: 0; }
      .asnd-input { width: 100%; }
      .asnd-number { max-width: 160px; }
      .asnd-time { width: auto; min-width: 110px; }
      .asnd-time-row { display: flex; align-items: flex-end; gap: 10px; flex-wrap: wrap; }
      .asnd-time-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .asnd-switch-block { display: flex; flex-direction: column; gap: 4px; }
      .asnd-select:focus-visible, .asnd-input:focus-visible, .asnd-preview:focus-visible, .asnd-switch:focus-visible, .asnd-reset:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
      .asnd-select:disabled, .asnd-input:disabled, .asnd-switch:disabled, .asnd-preview:disabled, .asnd-reset:disabled { opacity: 0.5; cursor: default; }
      .asnd-input[aria-invalid="true"] { border-color: var(--dsw-alias-state-error-primary); }
      .asnd-preview { appearance: none; box-sizing: border-box; flex: none; height: 28px; padding: 0 10px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 6px; background: transparent; font: inherit; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-primary); cursor: pointer; }
      @media (hover: hover) { .asnd-preview:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-1); } }
      .asnd-switch-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding-top: 2px; }
      .asnd-switch-label { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
      .asnd-switch { appearance: none; -webkit-appearance: none; position: relative; flex: none; width: 32px; height: 18px; margin: 0; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 999px; background: var(--dsw-alias-bg-layer-1); cursor: pointer; transition: background 120ms ease, border-color 120ms ease; }
      .asnd-switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: var(--dsw-alias-label-secondary); transition: transform 120ms ease, background 120ms ease; }
      .asnd-switch:checked { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
      .asnd-switch:checked::after { transform: translateX(14px); background: var(--dsw-alias-bg-layer-1); }
      .asnd-section { display: flex; flex-direction: column; gap: 8px; padding-top: 12px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
      .asnd-subheading { margin: 0; font-size: 13px; font-weight: 600; line-height: 1.5; color: var(--dsw-alias-label-primary); }
      .asnd-duration-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .asnd-duration-label { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
      .asnd-field-error { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-state-error-primary); }
      .asnd-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 20px; flex-wrap: wrap; }
      .asnd-status { flex: 1; min-width: 160px; margin: 0; font-size: 12px; line-height: 1.5; }
      .asnd-actions { display: flex; align-items: center; gap: 10px; flex: none; }
      .asnd-error { color: var(--dsw-alias-state-error-primary); }
      .asnd-saved { color: var(--dsw-alias-state-success-primary); }
      .asnd-info { color: var(--dsw-alias-label-secondary); }
      .asnd-reset { appearance: none; display: inline-flex; align-items: center; flex: none; min-height: 28px; padding: 0 4px; border: 0; background: transparent; font: inherit; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-brand-primary); cursor: pointer; }
      .asnd-notice { margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
      @media (max-width: 540px) { .asnd-sound-grid { grid-template-columns: 1fr; } }
    `;

    const NOTIFICATIONS_CSS = `
      .pnot-root { box-sizing: border-box; width: 100%; max-width: 860px; margin: 0 auto; padding: 24px; display: flex; flex-direction: column; gap: 16px; color: var(--dsw-alias-label-primary); }
      .pnot-header { display: flex; flex-direction: column; gap: 4px; }
      .pnot-title { margin: 0; font-size: 20px; font-weight: 600; line-height: 1.4; }
      .pnot-intro { margin: 0; font-size: 13px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
      .pnot-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; }
      .pnot-filter { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 220px; }
      .pnot-filter-label { flex: none; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
      .pnot-select { box-sizing: border-box; height: 30px; max-width: 260px; min-width: 0; padding: 0 8px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 6px; background: var(--dsw-alias-bg-layer-1); font: inherit; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-primary); }
      .pnot-button { appearance: none; box-sizing: border-box; flex: none; height: 28px; padding: 0 10px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 6px; background: transparent; font: inherit; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-primary); cursor: pointer; }
      @media (hover: hover) { .pnot-button:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-1); border-color: var(--dsw-alias-brand-primary); } }
      .pnot-select:focus-visible, .pnot-button:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
      .pnot-select:disabled, .pnot-button:disabled { opacity: 0.5; cursor: default; }
      .pnot-feedback { display: flex; flex-direction: column; gap: 4px; }
      .pnot-status { margin: 0; font-size: 12px; line-height: 1.5; }
      .pnot-error { color: var(--dsw-alias-state-error-primary); }
      .pnot-success { color: var(--dsw-alias-state-success-primary); }
      .pnot-info { color: var(--dsw-alias-label-secondary); }
      .pnot-chips { display: flex; flex-wrap: wrap; gap: 8px; }
      .pnot-chip { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 999px; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); }
      .pnot-chip strong { font-size: 13px; color: var(--dsw-alias-label-primary); }
      .pnot-group { display: flex; flex-direction: column; gap: 8px; }
      .pnot-group-title { margin: 0; font-size: 13px; font-weight: 600; line-height: 1.5; color: var(--dsw-alias-label-primary); }
      .pnot-list { display: flex; flex-direction: column; gap: 6px; }
      .pnot-item { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); font: inherit; font-size: 13px; line-height: 1.5; color: var(--dsw-alias-label-primary); text-align: left; cursor: pointer; }
      @media (hover: hover) { .pnot-item:hover { border-color: var(--dsw-alias-brand-primary); } }
      .pnot-item:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
      .pnot-item-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
      .pnot-item-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .pnot-item-activity { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
      .pnot-item-action { flex: none; font-size: 12px; color: var(--dsw-alias-brand-primary); }
      .pnot-empty { margin: 0; padding: 16px; border: 0.5px dashed var(--dsw-alias-border-l2); border-radius: 10px; font-size: 13px; line-height: 1.5; color: var(--dsw-alias-label-secondary); text-align: center; }
    `;

    function normalize(value) {
      const source = value !== null && typeof value === 'object' ? value : {};
      const sound = (field) => typeof source[field] === 'string' ? source[field] : CONFIG_DEFAULTS[field];
      const flag = (field) => typeof source[field] === 'boolean' ? source[field] : CONFIG_DEFAULTS[field];
      const time = (field) => typeof source[field] === 'string' ? source[field] : CONFIG_DEFAULTS[field];
      const duration = (field) => typeof source[field] === 'number' || (typeof source[field] === 'string' && source[field].trim() !== '')
        ? String(source[field])
        : String(CONFIG_DEFAULTS[field]);
      const idleRaw = source.workerIdleSeconds;
      const idle = (typeof idleRaw === 'number' && Number.isFinite(idleRaw))
        || (typeof idleRaw === 'string' && idleRaw.trim() !== '' && Number.isFinite(Number(idleRaw)))
        ? Number(idleRaw)
        : CONFIG_DEFAULTS.workerIdleSeconds;
      return {
        enabled: flag('enabled'),
        onlyWhenUnfocused: flag('onlyWhenUnfocused'),
        quietHoursEnabled: flag('quietHoursEnabled'),
        quietHoursStart: time('quietHoursStart'),
        quietHoursEnd: time('quietHoursEnd'),
        approvalSoundEnabled: flag('approvalSoundEnabled'),
        approvalWindowsSound: sound('approvalWindowsSound'),
        approvalStrongReminder: flag('approvalStrongReminder'),
        approvalReminderDurationSeconds: duration('approvalReminderDurationSeconds'),
        questionSoundEnabled: flag('questionSoundEnabled'),
        questionWindowsSound: sound('questionWindowsSound'),
        questionStrongReminder: flag('questionStrongReminder'),
        questionReminderDurationSeconds: duration('questionReminderDurationSeconds'),
        doneSoundEnabled: flag('doneSoundEnabled'),
        doneWindowsSound: sound('doneWindowsSound'),
        doneStrongReminder: flag('doneStrongReminder'),
        doneReminderDurationSeconds: duration('doneReminderDurationSeconds'),
        workerIdleSeconds: idle,
      };
    }

    function reminderDurationNumber(value) {
      const number = Number(value);
      return Number.isInteger(number) && number >= 10 && number <= 600 ? number : undefined;
    }

    function configOp(field, value) {
      if (DURATION_FIELD_SET.has(field)) {
        const duration = reminderDurationNumber(value);
        return duration === undefined ? null : { op: 'set', path: [field], value: duration };
      }
      if (field === 'workerIdleSeconds') {
        const idle = Number(value);
        return Number.isFinite(idle) ? { op: 'set', path: [field], value: idle } : null;
      }
      return { op: 'set', path: [field], value: value };
    }

    async function loadSoundCatalog() {
      if (soundCatalogPromise !== undefined) return soundCatalogPromise;
      soundCatalogPromise = (async () => {
        try {
          if (typeof window.fetch !== 'function') throw new Error('fetch unavailable');
          const response = await window.fetch('/api/approval-sound.sounds', {
            headers: { accept: 'application/json' },
            cache: 'no-store',
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const payload = await response.json();
          const sounds = Array.isArray(payload && payload.sounds)
            ? payload.sounds.filter((name) => typeof name === 'string')
            : [];
          const defaults = payload && payload.defaults !== null && typeof payload.defaults === 'object'
            ? payload.defaults
            : null;
          return { ok: true, sounds, defaults };
        } catch {
          soundCatalogPromise = undefined;
          return { ok: false, sounds: [], defaults: null };
        }
      })();
      return soundCatalogPromise;
    }

    async function postCommand(payload) {
      try {
        if (typeof window.fetch !== 'function') return null;
        const init = {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        };
        if (typeof AbortSignal === 'function' && typeof AbortSignal.timeout === 'function') {
          init.signal = AbortSignal.timeout(5000);
        }
        const response = await window.fetch('/api/approval-sound.command', init);
        if (!response.ok) return null;
        const result = await response.json();
        return result !== null && typeof result === 'object' ? result : null;
      } catch {
        return null;
      }
    }

    async function postPageState(workPage) {
      try {
        if (typeof window.fetch !== 'function') return false;
        const init = {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ workPage }),
        };
        if (typeof AbortSignal === 'function' && typeof AbortSignal.timeout === 'function') {
          init.signal = AbortSignal.timeout(5000);
        }
        const response = await window.fetch('/api/approval-sound.page', init);
        return response.ok === true;
      } catch {
        return false;
      }
    }

    function archivedSetOf(workspaces) {
      const ids = workspaces && workspaces.archivedSessionIds;
      if (ids instanceof Set) return ids;
      return new Set(Array.isArray(ids) ? ids : []);
    }

    function workspaceLabelOf(workspace) {
      if (typeof workspace.title === 'string' && workspace.title.trim() !== '') return workspace.title;
      if (typeof workspace.path === 'string' && workspace.path !== '') return workspace.path;
      return String(workspace.workspaceId ?? workspace.id ?? '');
    }

    /**
     * Project notification items from the Session status, catalog and Workspace
     * snapshots shared by the badge and the notification page.
     */
    function buildNotificationModel(statuses, sessions, workspaces) {
      const archived = archivedSetOf(workspaces);
      const workspaceItems = Array.isArray(workspaces && workspaces.items) ? workspaces.items : [];
      const ids = Array.isArray(sessions && sessions.ids) ? sessions.ids : [];
      const byId = sessions && sessions.byId ? sessions.byId : {};
      const groups = { approval: [], question: [], planReview: [], done: [] };
      const membership = new Map();
      const workspaceOptions = [];
      const seenWorkspaces = new Set();
      for (const workspace of workspaceItems) {
        if (workspace === null || typeof workspace !== 'object') continue;
        const workspaceId = workspace.workspaceId ?? workspace.id;
        if (workspaceId === undefined || workspaceId === null || seenWorkspaces.has(workspaceId)) continue;
        seenWorkspaces.add(workspaceId);
        workspaceOptions.push({ id: workspaceId, label: workspaceLabelOf(workspace) });
        if (Array.isArray(workspace.sessionIds)) {
          for (const sessionId of workspace.sessionIds) {
            if (!membership.has(sessionId)) membership.set(sessionId, workspaceId);
          }
        }
      }
      let hasUngrouped = false;
      for (const id of ids) {
        const row = byId[id];
        if (!row || row.blank || row.origin === 'subagent' || archived.has(id)) continue;
        const workspaceId = membership.has(id) ? membership.get(id) : null;
        if (workspaceId === null) hasUngrouped = true;
        const status = statuses && typeof statuses.get === 'function' ? statuses.get(id) : undefined;
        if (!status) continue;
        const item = {
          id,
          title: row.displayTitle || row.title || String(id),
          updatedAt: typeof row.updatedAt === 'number' && Number.isFinite(row.updatedAt) ? row.updatedAt : undefined,
          workspaceId,
          filterValue: workspaceId === null ? 'ungrouped' : `workspace:${workspaceId}`,
        };
        const pending = status.pendingInteraction;
        if (pending && pending.review === undefined) {
          if (pending.kind === 'approval') groups.approval.push(item);
          else if (pending.kind === 'plan-review') groups.planReview.push(item);
          else groups.question.push(item);
        }
        if (status.completionUnread) groups.done.push(item);
      }
      const counts = {
        approval: groups.approval.length,
        question: groups.question.length,
        planReview: groups.planReview.length,
        done: groups.done.length,
      };
      const pendingCount = counts.approval + counts.question + counts.planReview;
      return {
        groups,
        counts,
        pendingCount,
        total: pendingCount + counts.done,
        workspaces: workspaceOptions,
        hasUngrouped,
      };
    }

    function sortByRecent(items) {
      return items.slice().sort((left, right) => (right.updatedAt ?? 0) - (left.updatedAt ?? 0));
    }

    function formatActivity(updatedAt, now, t) {
      if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt) || updatedAt <= 0) return null;
      const elapsed = Math.max(0, now - updatedAt);
      if (elapsed < 60 * 1000) return t('activityNow');
      const minutes = Math.floor(elapsed / (60 * 1000));
      if (minutes < 60) return t('activityMinutes', { count: minutes });
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return t('activityHours', { count: hours });
      return t('activityDays', { count: Math.floor(hours / 24) });
    }

    function promptKindOf(interaction) {
      return interaction.kind === 'approval' ? 'approval' : 'question';
    }

    // PendingApproval.key is page-local (`approval:N`, reset by a reload), so
    // the stable tool-call identity must win whenever it exists. Questions
    // already key by session + callId; their callId is equally stable.
    function promptIdentityOf(interaction) {
      if (typeof interaction.callId === 'string' && interaction.callId !== '') {
        return `call:${interaction.callId}`;
      }
      if (typeof interaction.key === 'string' && interaction.key !== '') {
        return `key:${interaction.key}`;
      }
      return undefined;
    }

    function withTimeout(promise, ms = 5000) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { reject(new Error('Request timed out')); }, ms);
        Promise.resolve(promise).then(
          (value) => { clearTimeout(timer); resolve(value); },
          (error) => { clearTimeout(timer); reject(error); },
        );
      });
    }

    function Settings(props) {
      const { t, view, form } = props;
      const snapshot = form ? form.state : undefined;
      const ready = snapshot !== undefined && snapshot.status === 'ready' && snapshot.value !== undefined;
      const saved = React.useMemo(
        () => ready ? normalize(snapshot.value) : null,
        [ready, snapshot && snapshot.value],
      );
      const savedJson = saved === null ? '' : JSON.stringify(saved);
      const [draft, setDraft] = React.useState(saved);
      const [soundCatalog, setSoundCatalog] = React.useState(null);
      const [searches, setSearches] = React.useState({});
      const [saving, setSaving] = React.useState(false);
      const [previewing, setPreviewing] = React.useState(null);
      const [previewOutcome, setPreviewOutcome] = React.useState(null);
      const [fieldErrors, setFieldErrors] = React.useState({});
      const [saveError, setSaveError] = React.useState(null);
      const [previewError, setPreviewError] = React.useState(null);
      const [previewQueued, setPreviewQueued] = React.useState(false);
      const [savedNotice, setSavedNotice] = React.useState(false);
      const saveSequence = React.useRef(0);
      const durationTimers = React.useRef({});
      const pendingDurations = React.useRef({});
      const baseline = React.useRef(savedJson);
      const uid = React.useId();
      const ids = {
        settingsHeading: `${uid}-settings-heading`,
        enabled: `${uid}-enabled`,
        enabledHint: `${uid}-enabled-hint`,
        onlyWhenUnfocused: `${uid}-only-when-unfocused`,
        onlyWhenUnfocusedHint: `${uid}-only-when-unfocused-hint`,
        quietHoursEnabled: `${uid}-quiet-hours-enabled`,
        quietHoursStart: `${uid}-quiet-hours-start`,
        quietHoursEnd: `${uid}-quiet-hours-end`,
        quietHoursHint: `${uid}-quiet-hours-hint`,
        reminderHint: `${uid}-reminder-hint`,
      };
      for (const kind of KINDS) {
        ids[`${kind}Title`] = `${uid}-${kind}-title`;
        ids[kind] = `${uid}-${kind}`;
        ids[`${kind}Hint`] = `${uid}-${kind}-hint`;
        ids[`${kind}Enabled`] = `${uid}-${kind}-enabled`;
        ids[`${kind}Strong`] = `${uid}-${kind}-strong`;
        ids[`${kind}Search`] = `${uid}-${kind}-search`;
        ids[`${kind}Duration`] = `${uid}-${kind}-duration`;
        ids[`${kind}DurationHint`] = `${uid}-${kind}-duration-hint`;
        ids[`${kind}DurationError`] = `${uid}-${kind}-duration-error`;
      }

      React.useEffect(() => {
        let alive = true;
        void loadSoundCatalog().then((catalog) => {
          if (alive) setSoundCatalog(catalog);
        });
        return () => { alive = false; };
      }, []);

      React.useEffect(() => {
        if (savedJson === '') return;
        const previousText = baseline.current;
        let previous = null;
        try { previous = previousText === '' ? null : JSON.parse(previousText); } catch { previous = null; }
        baseline.current = savedJson;
        setDraft((current) => {
          if (current === null) return saved;
          if (previous === null) return current;
          const fields = new Set([...Object.keys(previous), ...Object.keys(saved)]);
          let next = current;
          let changedField = false;
          for (const field of fields) {
            if (Object.is(current[field], previous[field]) && !Object.is(saved[field], current[field])) {
              if (!changedField) {
                next = { ...current };
                changedField = true;
              }
              next[field] = saved[field];
            }
          }
          return changedField ? next : current;
        });
      }, [savedJson, saved]);

      React.useEffect(() => () => {
        const timers = durationTimers.current;
        const pending = pendingDurations.current;
        const ops = [];
        for (const field of Object.keys(timers)) {
          clearTimeout(timers[field]);
          delete timers[field];
        }
        for (const [field, value] of Object.entries(pending)) {
          const op = configOp(field, value);
          if (op !== null) ops.push(op);
        }
        pendingDurations.current = {};
        if (ops.length > 0 && form && snapshot && snapshot.writable === true) {
          void form.mutate(ops).catch(() => {});
        }
      }, []);

      React.useEffect(() => {
        if (!savedNotice) return undefined;
        const timer = setTimeout(() => { setSavedNotice(false); }, 1800);
        return () => clearTimeout(timer);
      }, [savedNotice]);

      if (view === 'summary') return t('summary');
      if (!form) return h('p', { className: 'asnd-notice', role: 'status' }, t('unavailable'));
      if (snapshot === undefined || snapshot.status === 'loading') {
        return h('p', { className: 'asnd-notice', role: 'status' }, t('loading'));
      }
      if (snapshot.status === 'unavailable' || !ready) {
        return h('p', { className: 'asnd-notice', role: 'status' }, t('unavailable'));
      }
      if (draft === null) return h('p', { className: 'asnd-notice', role: 'status' }, t('loading'));

      const writable = snapshot.writable === true;
      const disabled = !writable;
      const language = t('language') === 'zh' ? 'zh' : 'en';
      const defaults = soundCatalog && soundCatalog.defaults ? normalize(soundCatalog.defaults) : null;

      const rollbackFields = (fields, attempted) => {
        let previous = null;
        try { previous = baseline.current === '' ? null : JSON.parse(baseline.current); } catch { previous = null; }
        if (previous === null) return;
        setDraft((current) => {
          if (current === null) return current;
          let next = current;
          let changedField = false;
          for (const field of fields) {
            if (Object.is(current[field], attempted[field])
              && !Object.is(previous[field], current[field])) {
              if (!changedField) {
                next = { ...current };
                changedField = true;
              }
              next[field] = previous[field];
            }
          }
          return changedField ? next : current;
        });
      };

      // Save only the fields named here: switching one option must not rewrite
      // the whole section, and a failed write reverts just the attempted fields.
      const autoSave = async (fields, source) => {
        if (!writable) return;
        const sequence = ++saveSequence.current;
        setSaving(true);
        try {
          const ops = [];
          for (const field of fields) {
            const op = configOp(field, source[field]);
            if (op !== null) ops.push(op);
          }
          if (ops.length === 0) return;
          const accepted = await withTimeout(form.mutate(ops));
          if (accepted) {
            setSaveError(null);
            setSavedNotice(true);
          } else {
            setSaveError(t('saveFailed'));
            rollbackFields(fields, source);
          }
        } catch {
          setSaveError(t('saveFailed'));
          rollbackFields(fields, source);
        } finally {
          if (sequence === saveSequence.current) setSaving(false);
        }
      };

      const clearNotices = () => {
        setSavedNotice(false);
        setPreviewQueued(false);
        setPreviewOutcome(null);
        setSaveError(null);
        setPreviewError(null);
      };

      const cancelDurationTimer = (field) => {
        const timers = durationTimers.current;
        if (timers[field] !== undefined) {
          clearTimeout(timers[field]);
          delete timers[field];
        }
        delete pendingDurations.current[field];
      };

      const cancelAllDurationTimers = () => {
        const timers = durationTimers.current;
        for (const field of Object.keys(timers)) {
          clearTimeout(timers[field]);
          delete timers[field];
        }
        pendingDurations.current = {};
      };

      const change = (field, value) => {
        if (!writable) return;
        const next = { ...draft, [field]: value };
        setDraft(next);
        clearNotices();
        if (DURATION_FIELD_SET.has(field)) {
          const duration = reminderDurationNumber(value);
          setFieldErrors((current) => ({
            ...current,
            [field]: duration === undefined ? t('invalidDuration') : undefined,
          }));
          cancelDurationTimer(field);
          if (duration === undefined) return;
          pendingDurations.current[field] = value;
          durationTimers.current[field] = setTimeout(() => {
            delete durationTimers.current[field];
            delete pendingDurations.current[field];
            void autoSave([field], next);
          }, 400);
          return;
        }
        void autoSave([field], next);
      };

      const requestPreview = async (kind) => {
        if (previewing !== null) return;
        setPreviewError(null);
        setPreviewQueued(false);
        setPreviewOutcome(null);
        setPreviewing(kind);
        try {
          const result = await postCommand({
            type: 'preview',
            kind,
            windowsSound: draft[`${kind}WindowsSound`],
          });
          if (result !== null && result.ok === true) {
            setPreviewQueued(true);
            setPreviewOutcome({ kind, ok: true });
          } else {
            setPreviewError(t('previewFailed'));
            setPreviewOutcome({ kind, ok: false });
          }
        } finally {
          setPreviewing(null);
        }
      };

      const restoreDefaults = () => {
        if (!writable || defaults === null) return;
        cancelAllDurationTimers();
        setDraft(defaults);
        setFieldErrors({});
        clearNotices();
        void autoSave(RESTORE_FIELDS, defaults);
      };

      const soundLabel = (file) => {
        const label = SOUND_LABELS[file];
        let text = label ? label[language] : file.replace(/\.wav$/i, '');
        if (soundCatalog && soundCatalog.ok && !soundCatalog.sounds.includes(file)) {
          text += ` · ${t('soundMissing')}`;
        }
        return text;
      };

      const soundMatches = (file, query) => {
        const needle = query.trim().toLowerCase();
        if (needle === '') return true;
        const label = SOUND_LABELS[file];
        const candidates = [file, file.replace(/\.wav$/i, '')];
        if (label) candidates.push(label[language], label.en, label.zh);
        return candidates.some((candidate) => candidate.toLowerCase().includes(needle));
      };

      const soundOptionGroups = (shown) => {
        const common = COMMON_SOUNDS.filter((file) => shown.includes(file));
        const other = shown.filter((file) => !COMMON_SOUNDS.includes(file)).sort((a, b) => a.localeCompare(b));
        const make = (file) => h('option', { key: file, value: file }, soundLabel(file));
        const groups = [];
        if (common.length > 0) groups.push(h('optgroup', { key: 'common', label: t('commonSounds') }, common.map(make)));
        if (other.length > 0) groups.push(h('optgroup', { key: 'other', label: t('otherSounds') }, other.map(make)));
        return groups;
      };

      const soundField = (kind) => {
        const selected = draft[`${kind}WindowsSound`];
        const query = typeof searches[kind] === 'string' ? searches[kind] : '';
        const candidates = soundCatalog && soundCatalog.ok ? soundCatalog.sounds.slice() : [];
        if (selected && !candidates.includes(selected)) candidates.push(selected);
        const matched = candidates.filter((file) => soundMatches(file, query));
        const shown = selected && !matched.includes(selected) ? [selected, ...matched] : matched;
        const noMatches = query.trim() !== '' && matched.length === 0;
        const durationField = DURATION_FIELDS[kind];
        const durationError = fieldErrors[durationField];
        const soundOn = draft[SOUND_ENABLED_FIELDS[kind]] === true;
        const strongOn = draft[STRONG_REMINDER_FIELDS[kind]] === true;
        const previewState = previewOutcome !== null && previewOutcome.kind === kind ? previewOutcome : null;
        return h('article', { key: kind, className: 'asnd-sound-card', 'aria-labelledby': ids[`${kind}Title`] },
          h('div', { className: 'asnd-card-head' },
            h('label', { id: ids[`${kind}Title`], className: 'asnd-card-title', htmlFor: ids[kind] }, t(kind)),
            h('button', {
              type: 'button',
              className: 'asnd-preview',
              disabled: previewing !== null,
              'aria-label': previewing === kind
                ? t('previewingNamed', { name: t(kind) })
                : t('previewNamed', { name: t(kind) }),
              'aria-busy': previewing === kind ? true : undefined,
              onClick: () => { void requestPreview(kind); },
            }, previewing === kind ? t('previewing') : t('preview')),
          ),
          h('p', { id: ids[`${kind}Hint`], className: 'asnd-hint asnd-kind-hint' }, t(`${kind}Hint`)),
          h('p', {
            className: `asnd-hint ${previewState !== null && !previewState.ok ? 'asnd-error' : 'asnd-info'}`,
            role: 'status',
            'aria-live': 'polite',
          }, previewState === null ? '' : t(previewState.ok ? 'previewQueuedShort' : 'previewFailedShort')),
          h('label', { className: 'asnd-switch-row', htmlFor: ids[`${kind}Enabled`] },
            h('span', { className: 'asnd-switch-label' }, t('soundEnabled')),
            h('input', {
              id: ids[`${kind}Enabled`],
              className: 'asnd-switch',
              type: 'checkbox',
              role: 'switch',
              'aria-label': t('soundEnabledFor', { name: t(kind) }),
              'aria-describedby': ids[`${kind}Hint`],
              checked: soundOn,
              disabled,
              onChange: (event) => { change(SOUND_ENABLED_FIELDS[kind], event.target.checked); },
            }),
          ),
          h('input', {
            id: ids[`${kind}Search`],
            className: 'asnd-input asnd-search',
            type: 'search',
            value: query,
            placeholder: t('searchSounds'),
            'aria-label': t('searchSoundsFor', { name: t(kind) }),
            disabled,
            autoComplete: 'off',
            spellCheck: false,
            onChange: (event) => {
              const value = event.target.value;
              setSearches((current) => ({ ...current, [kind]: value }));
            },
          }),
          noMatches
            ? h('p', { className: 'asnd-hint', role: 'status' }, t('noMatchingSounds'))
            : null,
          h('select', {
            id: ids[kind],
            className: 'asnd-select',
            value: selected,
            disabled,
            'aria-describedby': ids[`${kind}Hint`],
            onChange: (event) => { change(`${kind}WindowsSound`, event.target.value); },
          }, soundOptionGroups(shown)),
          h('label', { className: 'asnd-switch-row', htmlFor: ids[`${kind}Strong`] },
            h('span', { className: 'asnd-switch-label' }, t('reminder')),
            h('input', {
              id: ids[`${kind}Strong`],
              className: 'asnd-switch',
              type: 'checkbox',
              role: 'switch',
              'aria-label': t('strongReminderFor', { name: t(kind) }),
              'aria-describedby': ids.reminderHint,
              checked: strongOn,
              disabled: disabled || !soundOn,
              onChange: (event) => { change(STRONG_REMINDER_FIELDS[kind], event.target.checked); },
            }),
          ),
          h('div', { className: 'asnd-duration-field' },
            h('label', { className: 'asnd-duration-label', htmlFor: ids[`${kind}Duration`] }, t(`${kind}Duration`)),
            h('input', {
              id: ids[`${kind}Duration`],
              className: 'asnd-input asnd-number',
              type: 'number',
              min: 10,
              max: 600,
              step: 1,
              value: draft[durationField],
              disabled: disabled || !soundOn,
              'aria-describedby': [
                ids[`${kind}DurationHint`],
                durationError ? ids[`${kind}DurationError`] : null,
              ].filter(Boolean).join(' '),
              'aria-invalid': durationError ? true : undefined,
              onChange: (event) => { change(durationField, event.target.value); },
            }),
          ),
          durationError
            ? h('p', { id: ids[`${kind}DurationError`], className: 'asnd-field-error', role: 'alert' }, durationError)
            : null,
          h('p', { id: ids[`${kind}DurationHint`], className: 'asnd-hint' }, t(`${kind}DurationHint`)),
        );
      };

      const statusText = saveError !== null
        ? h('p', { className: 'asnd-status asnd-error', role: 'alert' }, saveError)
        : previewError !== null
          ? h('p', { className: 'asnd-status asnd-error', role: 'alert' }, previewError)
          : saving
            ? h('p', { className: 'asnd-status asnd-info', role: 'status' }, t('saving'))
            : previewQueued
              ? h('p', { className: 'asnd-status asnd-info', role: 'status' }, t('previewQueued'))
              : savedNotice
                ? h('p', { className: 'asnd-status asnd-saved', role: 'status' }, t('saved'))
                : h('p', { className: 'asnd-status', 'aria-hidden': true });

      return h('section', { className: 'asnd-root', 'aria-labelledby': ids.settingsHeading },
        h('style', { dangerouslySetInnerHTML: { __html: SETTINGS_CSS } }),
        h('h4', { id: ids.settingsHeading, className: 'asnd-heading' }, t('settingsHeading')),
        h('div', null,
          h('p', { className: 'asnd-intro' }, t('intro')),
          h('p', { className: 'asnd-scope' }, t('scopeSummary')),
        ),
        h('details', { className: 'asnd-rules' },
          h('summary', null, t('rulesTitle')),
          h('p', null, t('ringRule')),
          h('p', { id: ids.reminderHint }, t('reminderHint')),
        ),
        !writable ? h('p', { className: 'asnd-notice', role: 'status' }, t('readOnly')) : null,
        soundCatalog !== null && soundCatalog.ok !== true
          ? h('p', { className: 'asnd-notice', role: 'status' }, t('catalogUnavailable'))
          : null,
        h('div', { className: 'asnd-section' },
          h('h5', { className: 'asnd-subheading' }, t('generalHeading')),
          h('div', { className: 'asnd-switch-block' },
            h('label', { className: 'asnd-switch-row', htmlFor: ids.enabled },
              h('span', { className: 'asnd-switch-label' }, t('enabled')),
              h('input', {
                id: ids.enabled,
                className: 'asnd-switch',
                type: 'checkbox',
                role: 'switch',
                'aria-label': t('enabled'),
                'aria-describedby': ids.enabledHint,
                checked: draft.enabled === true,
                disabled,
                onChange: (event) => { change('enabled', event.target.checked); },
              }),
            ),
            h('p', { id: ids.enabledHint, className: 'asnd-hint' }, t('enabledHint')),
          ),
          h('div', { className: 'asnd-switch-block' },
            h('label', { className: 'asnd-switch-row', htmlFor: ids.onlyWhenUnfocused },
              h('span', { className: 'asnd-switch-label' }, t('onlyWhenUnfocused')),
              h('input', {
                id: ids.onlyWhenUnfocused,
                className: 'asnd-switch',
                type: 'checkbox',
                role: 'switch',
                'aria-label': t('onlyWhenUnfocused'),
                'aria-describedby': ids.onlyWhenUnfocusedHint,
                checked: draft.onlyWhenUnfocused === true,
                disabled,
                onChange: (event) => { change('onlyWhenUnfocused', event.target.checked); },
              }),
            ),
            h('p', { id: ids.onlyWhenUnfocusedHint, className: 'asnd-hint' }, t('onlyWhenUnfocusedHint')),
          ),
          h('div', { className: 'asnd-switch-block' },
            h('label', { className: 'asnd-switch-row', htmlFor: ids.quietHoursEnabled },
              h('span', { className: 'asnd-switch-label' }, t('quietHours')),
              h('input', {
                id: ids.quietHoursEnabled,
                className: 'asnd-switch',
                type: 'checkbox',
                role: 'switch',
                'aria-label': t('quietHours'),
                'aria-describedby': ids.quietHoursHint,
                checked: draft.quietHoursEnabled === true,
                disabled,
                onChange: (event) => { change('quietHoursEnabled', event.target.checked); },
              }),
            ),
            h('div', { className: 'asnd-time-row' },
              h('div', { className: 'asnd-time-field' },
                h('label', { className: 'asnd-duration-label', htmlFor: ids.quietHoursStart }, t('quietHoursStart')),
                h('input', {
                  id: ids.quietHoursStart,
                  className: 'asnd-input asnd-time',
                  type: 'time',
                  value: draft.quietHoursStart,
                  disabled: disabled || draft.quietHoursEnabled !== true,
                  'aria-describedby': ids.quietHoursHint,
                  onChange: (event) => { change('quietHoursStart', event.target.value); },
                }),
              ),
              h('div', { className: 'asnd-time-field' },
                h('label', { className: 'asnd-duration-label', htmlFor: ids.quietHoursEnd }, t('quietHoursEnd')),
                h('input', {
                  id: ids.quietHoursEnd,
                  className: 'asnd-input asnd-time',
                  type: 'time',
                  value: draft.quietHoursEnd,
                  disabled: disabled || draft.quietHoursEnabled !== true,
                  'aria-describedby': ids.quietHoursHint,
                  onChange: (event) => { change('quietHoursEnd', event.target.value); },
                }),
              ),
            ),
            h('p', { id: ids.quietHoursHint, className: 'asnd-hint' }, t('quietHoursHint')),
          ),
        ),
        h('div', { className: 'asnd-section' },
          h('h5', { className: 'asnd-subheading' }, t('soundsTitle')),
          h('div', { className: 'asnd-sound-grid' }, KINDS.map(soundField)),
        ),
        h('div', { className: 'asnd-footer' },
          statusText,
          h('div', { className: 'asnd-actions' },
            h('button', {
              type: 'button',
              className: 'asnd-reset',
              disabled: disabled || defaults === null,
              onClick: restoreDefaults,
            }, t('restoreDefaults')),
          ),
        ),
      );
    }

    function NotificationCenter(props) {
      const { t, useSessionStatus, useSessions, useWorkspaces, openSession, markRead, now } = props;
      const statuses = useSessionStatus((map) => map);
      const sessions = useSessions((state) => state);
      const workspaces = useWorkspaces((state) => state);
      const [workspaceFilter, setWorkspaceFilter] = React.useState('all');
      const [marking, setMarking] = React.useState(false);
      const [markOutcome, setMarkOutcome] = React.useState(null);
      const [clockNow, setClockNow] = React.useState(() => Date.now());
      const uid = React.useId();
      const filterId = `${uid}-workspace-filter`;
      const model = buildNotificationModel(statuses, sessions, workspaces);
      React.useEffect(() => {
        if (typeof now === 'number' && Number.isFinite(now)) return undefined;
        const timer = setInterval(() => { setClockNow(Date.now()); }, 30_000);
        return () => { clearInterval(timer); };
      }, [now]);
      const currentTime = typeof now === 'number' && Number.isFinite(now) ? now : clockNow;
      const filterOptions = [
        { value: 'all', label: t('allWorkspaces') },
        ...model.workspaces.map((workspace) => ({ value: `workspace:${workspace.id}`, label: workspace.label })),
        ...(model.hasUngrouped ? [{ value: 'ungrouped', label: t('ungroupedWorkspace') }] : []),
      ];
      const activeFilter = filterOptions.some((option) => option.value === workspaceFilter) ? workspaceFilter : 'all';
      const passes = (item) => activeFilter === 'all' || item.filterValue === activeFilter;
      const groups = {};
      for (const [key] of GROUP_DEFS) groups[key] = sortByRecent(model.groups[key].filter(passes));
      const shownGroups = GROUP_DEFS
        .map(([key, labelKey], order) => {
          const items = groups[key];
          const latest = items.reduce((value, item) => Math.max(value, item.updatedAt ?? 0), 0);
          return { key, labelKey, items, latest, order };
        })
        .filter((group) => group.items.length > 0)
        .sort((left, right) => (right.latest - left.latest) || (left.order - right.order));
      const approvalCount = groups.approval.length;
      const questionCount = groups.question.length;
      const planReviewCount = groups.planReview.length;
      const doneCount = groups.done.length;
      const pendingCount = approvalCount + questionCount + planReviewCount;
      const total = pendingCount + doneCount;
      const markTargets = groups.done.map((item) => item.id);

      const markAllRead = async () => {
        if (marking || markTargets.length === 0) return;
        const targets = markTargets.slice();
        const allScope = activeFilter === 'all';
        setMarking(true);
        setMarkOutcome(null);
        try {
          const attempts = targets.map((id) => {
            try {
              if (typeof markRead !== 'function') return Promise.reject(new Error('Session status is unavailable.'));
              return withTimeout(Promise.resolve(markRead(id, false)));
            } catch (error) {
              return Promise.reject(error);
            }
          });
          const results = await Promise.allSettled(attempts);
          if (results.some((result) => result.status === 'rejected')) {
            setMarkOutcome({ tone: 'error', key: 'markReadFailed' });
          } else {
            setMarkOutcome({
              tone: 'success',
              key: allScope ? 'markedRead' : 'markedReadVisible',
              count: targets.length,
            });
          }
        } catch {
          setMarkOutcome({ tone: 'error', key: 'markReadFailed' });
        } finally {
          setMarking(false);
        }
      };

      const feedback = [];
      if (markOutcome !== null) {
        feedback.push(h('p', {
          key: 'mark',
          className: `pnot-status ${markOutcome.tone === 'error' ? 'pnot-error' : 'pnot-success'}`,
          role: markOutcome.tone === 'error' ? 'alert' : 'status',
        }, t(markOutcome.key, markOutcome.count !== undefined ? { count: markOutcome.count } : undefined)));
      }

      return h('section', { className: 'pnot-root', 'aria-label': t('notifications') },
        h('style', { dangerouslySetInnerHTML: { __html: NOTIFICATIONS_CSS } }),
        h('div', { className: 'pnot-header' },
          h('h2', { className: 'pnot-title' }, t('notifications')),
          h('p', { className: 'pnot-intro' }, t('notificationsIntro')),
        ),
        h('div', { className: 'pnot-toolbar' },
          h('div', { className: 'pnot-filter' },
            h('label', { className: 'pnot-filter-label', htmlFor: filterId }, t('workspaceFilter')),
            h('select', {
              id: filterId,
              className: 'pnot-select',
              value: activeFilter,
              'aria-label': t('workspaceFilter'),
              onChange: (event) => {
                setWorkspaceFilter(event.target.value);
                setMarkOutcome(null);
              },
            }, filterOptions.map((option) => h('option', { key: option.value, value: option.value }, option.label))),
          ),
          h('button', {
            type: 'button',
            className: 'pnot-button pnot-mark-read',
            disabled: marking || markTargets.length === 0,
            'aria-busy': marking ? true : undefined,
            title: markTargets.length === 0 ? t('markAllReadNone') : undefined,
            onClick: () => { void markAllRead(); },
          }, marking
            ? t('markingRead')
            : activeFilter === 'all' || markTargets.length === 0
              ? t('markAllRead')
              : t('markVisibleRead', { count: markTargets.length })),
        ),
        feedback.length > 0 ? h('div', { className: 'pnot-feedback' }, feedback) : null,
        total > 0
          ? h('div', { className: 'pnot-chips' },
            h('span', { className: 'pnot-chip' }, t('pendingActions'), h('strong', null, String(pendingCount))),
            h('span', { className: 'pnot-chip' }, t('unreadCompletion'), h('strong', null, String(doneCount))),
          )
          : null,
        total === 0
          ? h('p', { className: 'pnot-empty' }, activeFilter === 'all' ? t('noNotifications') : t('noNotificationsInFilter'))
          : shownGroups.map((group) => h('div', { key: group.key, className: 'pnot-group' },
            h('h3', { className: 'pnot-group-title' }, `${t(group.labelKey)} · ${group.items.length}`),
            h('div', { className: 'pnot-list' },
              group.items.map((item) => {
                const activity = formatActivity(item.updatedAt, currentTime, t);
                return h('button', {
                  key: `item-${group.key}-${item.id}`,
                  type: 'button',
                  className: 'pnot-item',
                  onClick: () => { if (typeof openSession === 'function') openSession(item.id); },
                },
                h('span', { className: 'pnot-item-main' },
                  h('span', { className: 'pnot-item-title' }, item.title),
                  activity !== null ? h('span', { className: 'pnot-item-activity' }, activity) : null,
                ),
                h('span', { className: 'pnot-item-action' }, t('openSession')));
              }),
            ),
          )),
      );
    }

    function SectionIcon(props) {
      const size = props.size ?? 16;
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 36 36',
        fill: 'none',
        'aria-hidden': true,
        style: { opacity: props.active === false ? 0.7 : 1 },
      },
      h('path', {
        d: 'M8.4 13.6H12.1L18.3 8.1C19.2 7.3 20.5 7.9 20.5 9.1V26.9C20.5 28.1 19.2 28.7 18.3 27.9L12.1 22.4H8.4C7.3 22.4 6.6 21.7 6.6 20.6V15.4C6.6 14.3 7.3 13.6 8.4 13.6Z',
        fill: 'currentColor',
      }),
      h('path', {
        d: 'M22.6 14.6A4.5 4.5 0 0 1 22.6 21.4',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2.4,
        strokeLinecap: 'round',
      }),
      h('path', {
        d: 'M25.4 11.8A7 7 0 0 1 25.4 24.2',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2.4,
        strokeLinecap: 'round',
      }),
      h('circle', { cx: 30.2, cy: 7.4, r: 2.2, fill: 'currentColor' }));
    }

    function NotificationIcon(props) {
      const size = props.size ?? 18;
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        'aria-hidden': true,
        style: { opacity: props.active === false ? 0.7 : 1 },
      },
      h('path', {
        d: 'M5 13V6.5A1.5 1.5 0 0 1 6.5 5h11A1.5 1.5 0 0 1 19 6.5V13',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }),
      h('path', {
        d: 'M3.8 13h4.3l1.3 2.2h5.2l1.3-2.2h4.3v5.3A1.5 1.5 0 0 1 18.7 20H5.3a1.5 1.5 0 0 1-1.5-1.7V13Z',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }));
    }

    return {
      inject: ['slots', 'locale', 'uiSession', 'uiSession.sessionStatus', 'uiWorkspace'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'approval-sound: dictionaries');
        const translate = ctx.locale.bind(NS);

        // A strong reminder may stop on keyboard/mouse activity only while the
        // conversation work page is actually visible in front. Global main
        // panels (plugins, marketplace, notifications, schedules) and dialogs
        // such as Settings are not the work page and must not consume input as
        // confirmation that the user saw the prompt.
        ctx.inject(['layout'], (layoutCtx) => {
          const panelInfo = layoutCtx.layout && layoutCtx.layout.panelInfo;
          if (!panelInfo || typeof panelInfo.getSnapshot !== 'function' || typeof panelInfo.subscribe !== 'function') return;
          ctx.effect(() => {
            let disposed = false;
            let reported = null;
            let sending = false;
            const modalOpen = () => {
              try {
                return typeof document !== 'undefined'
                  && typeof document.querySelector === 'function'
                  && document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
              } catch {
                return false;
              }
            };
            const workPageVisible = () => {
              try {
                return panelInfo.getSnapshot().activePanelId === null && !modalOpen();
              } catch {
                return false;
              }
            };
            const evaluate = () => {
              if (disposed || sending) return;
              const value = workPageVisible();
              if (value === reported) return;
              sending = true;
              void postPageState(value).then((accepted) => {
                sending = false;
                if (disposed) return;
                if (accepted) reported = value;
              });
            };
            const unsubscribePanel = panelInfo.subscribe(evaluate);
            const listeners = [];
            if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
              for (const type of ['focusin', 'pointerdown', 'keydown', 'visibilitychange']) {
                document.addEventListener(type, evaluate, true);
                listeners.push(() => document.removeEventListener(type, evaluate, true));
              }
            }
            const timer = setInterval(evaluate, 300);
            timer.unref?.();
            evaluate();
            return () => {
              disposed = true;
              clearInterval(timer);
              try { unsubscribePanel(); } catch {}
              for (const remove of listeners) {
                try { remove(); } catch {}
              }
            };
          }, 'approval-sound: work-page reporter');
        });

        ctx.effect(() => {
          const source = ctx.uiSession && ctx.uiSession.pendingInteractions;
          if (!source || typeof source.getSnapshot !== 'function' || typeof source.subscribe !== 'function') {
            return undefined;
          }
          let disposed = false;
          let retryTimer;
          let retryAttempt = 0;
          const acknowledged = new Set();
          const inFlight = new Set();
          const retry = () => {
            if (disposed || retryTimer !== undefined) return;
            const delay = Math.min(10_000, 1200 * 2 ** retryAttempt);
            retryAttempt += 1;
            retryTimer = setTimeout(() => {
              retryTimer = undefined;
              sync();
            }, delay);
          };
          const report = (token, sessionId, interaction) => {
            if (inFlight.has(token)) return;
            const kind = promptKindOf(interaction);
            const identity = promptIdentityOf(interaction);
            const payload = { type: 'prompt', kind, sessionId };
            if (identity !== undefined) payload.key = identity;
            inFlight.add(token);
            void postCommand(payload).then((result) => {
              inFlight.delete(token);
              if (disposed) return;
              if (result !== null && result.ok === true) {
                acknowledged.add(token);
                retryAttempt = 0;
              } else {
                retry();
              }
            }).catch(() => {
              inFlight.delete(token);
              if (!disposed) retry();
            });
          };
          // Every currently visible pending interaction is reported on startup
          // too; the Host dedupes reloads and second tabs by sessionId + kind + key.
          // A settled question/plan card shown for review is not a request for
          // attention and must never ring or consume a prompt key.
          const sync = () => {
            if (disposed) return;
            const current = new Set();
            for (const [sessionId, interaction] of source.getSnapshot()) {
              if (interaction === null || typeof interaction !== 'object') continue;
              if (interaction.review !== undefined) continue;
              const token = `${String(sessionId)}|${promptKindOf(interaction)}|${promptIdentityOf(interaction) ?? 'anonymous'}`;
              current.add(token);
              if (acknowledged.has(token) || inFlight.has(token)) continue;
              report(token, sessionId, interaction);
            }
            for (const token of [...acknowledged]) {
              if (!current.has(token)) acknowledged.delete(token);
            }
          };
          const onVisible = () => {
            if (typeof document === 'undefined' || document.visibilityState === 'visible') sync();
          };
          const listen = (target, type, handler) => {
            if (!target || typeof target.addEventListener !== 'function') return () => {};
            target.addEventListener(type, handler);
            return () => { target.removeEventListener(type, handler); };
          };
          const unsubscribers = [
            source.subscribe(sync),
            listen(window, 'online', sync),
            listen(window, 'focus', sync),
            listen(typeof document === 'undefined' ? undefined : document, 'visibilitychange', onVisible),
          ];
          sync();
          return () => {
            disposed = true;
            if (retryTimer !== undefined) clearTimeout(retryTimer);
            for (const unsubscribe of unsubscribers) {
              try { if (typeof unsubscribe === 'function') unsubscribe(); } catch {}
            }
          };
        }, 'approval-sound: user-facing prompt reporter');

        ctx.inject(['configForms'], (scope) => {
          const form = scope.configForms.get(ROW_ID);
          function BundleSettings(props) {
            const [snapshot, setSnapshot] = React.useState(() => form.getSnapshot());
            React.useEffect(() => {
              setSnapshot(form.getSnapshot());
              return form.subscribe(() => { setSnapshot(form.getSnapshot()); });
            }, []);
            return h(Settings, {
              ...props,
              t: typeof props.t === 'function' ? props.t : translate,
              form: { state: snapshot, mutate: (ops) => form.mutate(ops) },
            });
          }
          function SettingsIcon(props) {
            return h(SectionIcon, props);
          }
          function NotificationPanel(props) {
            return h(NotificationCenter, {
              ...props,
              t: typeof props.t === 'function' ? props.t : translate,
              openSession: (id) => { ctx.uiWorkspace.openSession(id); },
              markRead: (id, unread) => {
                const status = ctx.uiSession && ctx.uiSession.sessionStatus;
                if (!status || typeof status.mark !== 'function') {
                  return Promise.reject(new Error('Session status is unavailable.'));
                }
                return status.mark(id, unread);
              },
            });
          }
          function NotificationNavIcon(props) {
            return h(NotificationIcon, props);
          }
          function NotificationBadge(props) {
            const selectStatuses = typeof props.useSessionStatus === 'function' ? props.useSessionStatus : () => undefined;
            const selectSessions = typeof props.useSessions === 'function' ? props.useSessions : () => undefined;
            const selectWorkspaces = typeof props.useWorkspaces === 'function' ? props.useWorkspaces : () => undefined;
            const statuses = selectStatuses((map) => map);
            const sessions = selectSessions((state) => state);
            const workspaces = selectWorkspaces((state) => state);
            const model = buildNotificationModel(statuses, sessions, workspaces);
            if (model.total <= 0) return null;
            const label = translate('badgeLabel', { count: model.total });
            if (props.wide === false) {
              return h('span', {
                className: 'asnd-badge asnd-badge-dot',
                'aria-label': label,
                title: label,
                style: {
                  display: 'inline-block',
                  width: '8px',
                  height: '8px',
                  borderRadius: '999px',
                  background: 'var(--dsw-alias-brand-primary)',
                },
              });
            }
            return h('span', {
              className: 'asnd-badge',
              'aria-label': label,
              title: label,
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                minWidth: '16px',
                height: '16px',
                padding: '0 4px',
                boxSizing: 'border-box',
                borderRadius: '999px',
                background: 'var(--dsw-alias-brand-primary)',
                color: 'var(--dsw-alias-bg-layer-1)',
                fontSize: '11px',
                fontWeight: 600,
                lineHeight: '16px',
                fontVariantNumeric: 'tabular-nums',
              },
            }, model.total > 99 ? '99+' : String(model.total));
          }
          scope.effect(() => scope.configForms.whileServed([ROW_ID], () => {
            const disposers = [
              scope.slots.inject('plugins.bundle.config', () => scope.slots.register({
                name: 'plugins.bundle.config',
                key: PACKAGE,
                locale: NS,
              }, BundleSettings)),
              scope.slots.inject('settings.section', () => scope.slots.register({
                name: 'settings.section',
                id: ROW_ID,
                order: -5,
                label: () => translate('sectionLabel'),
                locale: NS,
              }, BundleSettings)),
              scope.slots.inject('settings.section.icon', () => scope.slots.register({
                name: 'settings.section.icon',
                id: ROW_ID,
                order: -5,
              }, SettingsIcon)),
              scope.slots.inject('main', () => scope.slots.register({
                name: 'main',
                key: NOTIFICATION_PANEL_ID,
                locale: NS,
              }, NotificationPanel)),
              scope.slots.inject('sidebar.panellist', () => scope.slots.register({
                name: 'sidebar.panellist',
                id: NOTIFICATION_PANEL_ID,
                order: 30,
                label: () => translate('notifications'),
              }, NotificationNavIcon)),
              scope.slots.inject('sidebar.panellist.trailing', () => scope.slots.register({
                name: 'sidebar.panellist.trailing',
                id: NOTIFICATION_PANEL_ID,
                order: 0,
              }, NotificationBadge)),
            ];
            return () => {
              for (const dispose of disposers) dispose();
            };
          }), 'approval-sound: settings and notification entries');
        });
      },
    };
  },
});
