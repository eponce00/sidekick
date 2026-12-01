// SideKick's interface icons. Each one draws the thing it stands for, on a 24-unit grid with
// round strokes, and most carry a soft tint of the text color under the outline, so they read
// in light and dark themes alike. Draw new icons the same way: an outline at the default stroke,
// TINT on the main shape, and nothing smaller than about 2 units, since most render at 12-16px.
// The drawings are SideKick's own; the grid and stroke follow Lucide's conventions (lucide.dev),
// so they sit well beside the lucide-react icons that artifacts still use.
import { createIcon, SOLID, SOLID_OUTLINED, TINT, TINT_ONLY } from './createIcon'

export type { IconComponent, IconProps } from './createIcon'

/** Done, keep, selected. */
export const Check = createIcon('Check', [['path', { d: 'M5 12.5 9.5 17 19 7' }]])

/** Close, remove, failed step. */
export const X = createIcon('X', [['path', { d: 'M6.5 6.5l11 11M17.5 6.5l-11 11' }]])

/** Add, new tab, larger text. */
export const Plus = createIcon('Plus', [['path', { d: 'M12 5v14M5 12h14' }]])

/** Smaller text, minimize. */
export const Minus = createIcon('Minus', [['path', { d: 'M5 12h14' }]])

/** Open a menu, next match. */
export const ChevronDown = createIcon('ChevronDown', [
  ['path', { d: 'M6.5 9.25 12 14.75l5.5-5.5' }]
])

/** Previous match. */
export const ChevronUp = createIcon('ChevronUp', [['path', { d: 'M6.5 14.75 12 9.25l5.5 5.5' }]])

/** Back, previous image. */
export const ChevronLeft = createIcon('ChevronLeft', [
  ['path', { d: 'M14.75 6.5 9.25 12l5.5 5.5' }]
])

/** Submenu, expand a row. */
export const ChevronRight = createIcon('ChevronRight', [
  ['path', { d: 'M9.25 6.5 14.75 12l-5.5 5.5' }]
])

/** Fold every project. */
export const ChevronsDownUp = createIcon('ChevronsDownUp', [
  ['path', { d: 'M7 4.5l5 5 5-5M7 19.5l5-5 5 5' }]
])

/** Unfold every project. */
export const ChevronsUpDown = createIcon('ChevronsUpDown', [
  ['path', { d: 'M7 9.5l5-5 5 5M7 14.5l5 5 5-5' }]
])

/** Send, move up. */
export const ArrowUp = createIcon('ArrowUp', [['path', { d: 'M12 19.5V5M6 10.5l6-6 6 6' }]])

/** Jump to latest, move down. */
export const ArrowDown = createIcon('ArrowDown', [['path', { d: 'M12 4.5V19M6 13.5l6 6 6-6' }]])

/** Back. */
export const ArrowLeft = createIcon('ArrowLeft', [['path', { d: 'M19.5 12H5M10.5 6l-6 6 6 6' }]])

/** Forward. */
export const ArrowRight = createIcon('ArrowRight', [['path', { d: 'M4.5 12H19M13.5 6l6 6-6 6' }]])

/** Continue a recent chat. */
export const ArrowUpRight = createIcon('ArrowUpRight', [['path', { d: 'M7 17 17 7M8.5 7H17v8.5' }]])

/** Keep a command running in the background. */
export const ArrowDownToLine = createIcon('ArrowDownToLine', [
  ['path', { d: 'M12 3.5V15M7 10l5 5 5-5M5 20h14' }]
])

/** Steer with a queued message now. */
export const ArrowUpToLine = createIcon('ArrowUpToLine', [
  ['path', { d: 'M5 4h14M12 20.5V9M7 14l5-5 5 5' }]
])

/** Send input to a command. */
export const CornerDownLeft = createIcon('CornerDownLeft', [
  ['path', { d: 'M19.5 4.5V11a3.5 3.5 0 0 1-3.5 3.5H5M9 10.5l-4 4 4 4' }]
])

/** Your message sent while it worked. */
export const CornerDownRight = createIcon('CornerDownRight', [
  ['path', { d: 'M4.5 4.5V11A3.5 3.5 0 0 0 8 14.5h11M15 10.5l4 4-4 4' }]
])

/** More actions. */
export const MoreHorizontal = createIcon('MoreHorizontal', [
  ['circle', { cx: 5.5, cy: 12, r: 1.85, ...SOLID }],
  ['circle', { cx: 12, cy: 12, r: 1.85, ...SOLID }],
  ['circle', { cx: 18.5, cy: 12, r: 1.85, ...SOLID }]
])

/** More actions (phone). */
export const MoreVertical = createIcon('MoreVertical', [
  ['circle', { cx: 12, cy: 5.5, r: 1.85, ...SOLID }],
  ['circle', { cx: 12, cy: 12, r: 1.85, ...SOLID }],
  ['circle', { cx: 12, cy: 18.5, r: 1.85, ...SOLID }]
])

/** Chats list (phone). */
export const Menu = createIcon('Menu', [['path', { d: 'M4 6.5h16M4 12h16M4 17.5h10' }]])

/** Drag to reorder. */
export const Grip = createIcon('Grip', [
  ['circle', { cx: 9, cy: 5.5, r: 1.6, ...SOLID }],
  ['circle', { cx: 15, cy: 5.5, r: 1.6, ...SOLID }],
  ['circle', { cx: 9, cy: 12, r: 1.6, ...SOLID }],
  ['circle', { cx: 15, cy: 12, r: 1.6, ...SOLID }],
  ['circle', { cx: 9, cy: 18.5, r: 1.6, ...SOLID }],
  ['circle', { cx: 15, cy: 18.5, r: 1.6, ...SOLID }]
])

/** A to-do not started yet. */
export const Circle = createIcon('Circle', [['circle', { cx: 12, cy: 12, r: 8.5 }]])

/** Live browser activity. */
export const Dot = createIcon('Dot', [['circle', { cx: 12, cy: 12, r: 8, ...SOLID }]])

/** Stop the reply, stopped helper. */
export const Stop = createIcon('Stop', [
  ['rect', { x: 4.5, y: 4.5, width: 15, height: 15, rx: 4, ...SOLID }]
])

/** Working, loading. */
export const Spinner = createIcon('Spinner', [
  ['circle', { cx: 12, cy: 12, r: 8.5, strokeOpacity: 0.22 }],
  ['path', { d: 'M12 3.5a8.5 8.5 0 0 1 8.5 8.5' }]
])

/** Maximize the window (Windows). */
export const WindowMaximize = createIcon('WindowMaximize', [
  ['rect', { x: 4.5, y: 4.5, width: 15, height: 15, rx: 2 }]
])

/** Restore the window (Windows). */
export const WindowRestore = createIcon('WindowRestore', [
  ['rect', { x: 4, y: 8, width: 12, height: 12, rx: 2 }],
  ['path', { d: 'M8 8V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2' }]
])

/** Open full screen. */
export const Maximize = createIcon('Maximize', [
  ['path', { d: 'M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5' }]
])

/** Back to normal size. */
export const Minimize = createIcon('Minimize', [
  ['path', { d: 'M4 14h6v6M20 10h-6V4M10 14l-6 6M14 10l6-6' }]
])

/** Open outside SideKick. */
export const ExternalLink = createIcon('ExternalLink', [
  [
    'path',
    {
      d: 'M19.5 13.5V17a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7.5a3 3 0 0 1 3-3h3.5M14 4h6v6M20 4l-8.5 8.5'
    }
  ]
])

/** Show or hide the sidebar. */
export const PanelLeft = createIcon('PanelLeft', [
  ['path', { d: 'M7 4h2.5v16H7a4 4 0 0 1-4-4V8a4 4 0 0 1 4-4Z', ...TINT_ONLY }],
  ['rect', { x: 3, y: 4, width: 18, height: 16, rx: 4 }],
  ['path', { d: 'M9.5 4v16' }]
])

/** Fold the side panel to its rail. */
export const PanelRightClose = createIcon('PanelRightClose', [
  ['path', { d: 'M14.5 4H17a4 4 0 0 1 4 4v8a4 4 0 0 1-4 4h-2.5Z', ...TINT_ONLY }],
  ['rect', { x: 3, y: 4, width: 18, height: 16, rx: 4 }],
  ['path', { d: 'M14.5 4v16M8 9.5l2.5 2.5L8 14.5' }]
])

/** Put a popped-out panel back. */
export const PictureInPicture = createIcon('PictureInPicture', [
  ['rect', { x: 2.75, y: 4, width: 18.5, height: 16, rx: 3.5 }],
  ['rect', { x: 11.5, y: 11.5, width: 6.5, height: 5.5, rx: 1.5, ...TINT }]
])

/** Commands, command palette. */
export const Command = createIcon('Command', [
  [
    'path',
    {
      d: 'M15 6.5v11a2.5 2.5 0 1 0 2.5-2.5h-11a2.5 2.5 0 1 0 2.5 2.5v-11a2.5 2.5 0 1 0-2.5 2.5h11a2.5 2.5 0 1 0-2.5-2.5'
    }
  ]
])

/** Mention project files and folders. */
export const At = createIcon('At', [
  ['circle', { cx: 12, cy: 12, r: 3.75 }],
  ['path', { d: 'M15.75 8.5v4.75a2.25 2.25 0 0 0 4.5 0V12a8.25 8.25 0 1 0-3.3 6.6' }]
])

/** Passed, finished. */
export const CircleCheck = createIcon('CircleCheck', [
  ['circle', { cx: 12, cy: 12, r: 9.5, ...TINT }],
  ['path', { d: 'M8.25 12.25l2.5 2.5 5-5' }]
])

/** Failed. */
export const CircleX = createIcon('CircleX', [
  ['circle', { cx: 12, cy: 12, r: 9.5, ...TINT }],
  ['path', { d: 'M9.25 9.25l5.5 5.5M14.75 9.25l-5.5 5.5' }]
])

/** Needs attention, interrupted. */
export const CircleAlert = createIcon('CircleAlert', [
  ['circle', { cx: 12, cy: 12, r: 9.5, ...TINT }],
  ['path', { d: 'M12 7.75v5M12 16.25h.01' }]
])

/** Warning. */
export const TriangleAlert = createIcon('TriangleAlert', [
  [
    'path',
    {
      d: 'M10.27 4.5a2 2 0 0 1 3.46 0l7.27 12.6A2 2 0 0 1 19.27 20H4.73A2 2 0 0 1 3 17.1Z',
      ...TINT
    }
  ],
  ['path', { d: 'M12 9.5v3.75M12 16.5h.01' }]
])

/** More about this. */
export const Info = createIcon('Info', [
  ['circle', { cx: 12, cy: 12, r: 9.5, ...TINT }],
  ['path', { d: 'M12 16.25v-4.75M12 7.75h.01' }]
])

/** What this means. */
export const CircleHelp = createIcon('CircleHelp', [
  ['circle', { cx: 12, cy: 12, r: 9.5, ...TINT }],
  ['path', { d: 'M9.5 9.6a2.6 2.6 0 0 1 5 1c0 1.75-2.5 2.1-2.5 3.4M12 17h.01' }]
])

/** You declined this step. */
export const Ban = createIcon('Ban', [
  ['circle', { cx: 12, cy: 12, r: 9.5, ...TINT }],
  ['path', { d: 'M5.75 5.75l12.5 12.5' }]
])

/** Skipped check, cancelled. */
export const CircleSlash = createIcon('CircleSlash', [
  ['circle', { cx: 12, cy: 12, r: 9.5, ...TINT }],
  ['path', { d: 'M9 15l6-6' }]
])

/** Check still running. */
export const CircleDashed = createIcon('CircleDashed', [
  ['circle', { cx: 12, cy: 12, r: 9, strokeDasharray: '2.2 4.08' }]
])

/** Continue, resume, run. */
export const Play = createIcon('Play', [
  [
    'path',
    {
      d: 'M6.75 5.6v12.8a1.5 1.5 0 0 0 2.25 1.3l10.4-6.4a1.5 1.5 0 0 0 0-2.6L9 4.3a1.5 1.5 0 0 0-2.25 1.3Z',
      ...TINT
    }
  ]
])

/** Pause a goal or schedule. */
export const Pause = createIcon('Pause', [
  ['rect', { x: 6, y: 4.5, width: 4, height: 15, rx: 1.5, ...TINT }],
  ['rect', { x: 14, y: 4.5, width: 4, height: 15, rx: 1.5, ...TINT }]
])

/** Refresh, check again. */
export const Refresh = createIcon('Refresh', [
  [
    'path',
    {
      d: 'M4 12a8 8 0 0 1 13.66-5.66L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.66 5.66L4 15.5M4 20v-4.5h4.5'
    }
  ]
])

/** Retry, answer again, reset. */
export const Retry = createIcon('Retry', [
  ['path', { d: 'M4 12a8 8 0 1 0 2.34-5.66L4 8.5M4 4v4.5h4.5' }]
])

/** Reload the page. */
export const Reload = createIcon('Reload', [
  ['path', { d: 'M20 12a8 8 0 1 1-2.34-5.66L20 8.5M20 4v4.5h-4.5' }]
])

/** Rewind to before this message. */
export const Undo = createIcon('Undo', [
  ['path', { d: 'M9 14 4.5 9.5 9 5M4.5 9.5H15a4.5 4.5 0 0 1 0 9h-3.5' }]
])

/** Steps before checking in. */
export const Footsteps = createIcon('Footsteps', [
  ['ellipse', { cx: 7.6, cy: 11.4, rx: 2.7, ry: 4.1, transform: 'rotate(-12 7.6 11.4)', ...TINT }],
  ['ellipse', { cx: 8.6, cy: 18.6, rx: 1.9, ry: 1.6, transform: 'rotate(-12 8.6 18.6)', ...TINT }],
  ['ellipse', { cx: 16.4, cy: 6.4, rx: 2.7, ry: 4.1, transform: 'rotate(12 16.4 6.4)', ...TINT }],
  ['ellipse', { cx: 15.4, cy: 13.6, rx: 1.9, ry: 1.6, transform: 'rotate(12 15.4 13.6)', ...TINT }]
])

/** Switch to light. */
export const Sun = createIcon('Sun', [
  ['circle', { cx: 12, cy: 12, r: 4, ...TINT }],
  [
    'path',
    {
      d: 'M12 4.75L12 2.75M17.13 6.87L18.54 5.46M19.25 12L21.25 12M17.13 17.13L18.54 18.54M12 19.25L12 21.25M6.87 17.13L5.46 18.54M4.75 12L2.75 12M6.87 6.87L5.46 5.46'
    }
  ]
])

/** Switch to dark. */
export const Moon = createIcon('Moon', [
  ['path', { d: 'M20 14.6A8.2 8.2 0 1 1 9.4 4a6.6 6.6 0 0 0 10.6 10.6Z', ...TINT }],
  ['path', { d: 'M17.5 3.25v3.5M15.75 5h3.5' }]
])

/** Search chats, find in chat. */
export const Search = createIcon('Search', [
  ['circle', { cx: 10.5, cy: 10.5, r: 7, ...TINT }],
  ['path', { d: 'M15.75 15.75 20.5 20.5' }]
])

/** Zoom the page in. */
export const ZoomIn = createIcon('ZoomIn', [
  ['circle', { cx: 10.5, cy: 10.5, r: 7, ...TINT }],
  ['path', { d: 'M15.75 15.75 20.5 20.5' }],
  ['path', { d: 'M10.5 7.75v5.5M7.75 10.5h5.5' }]
])

/** Zoom the page out. */
export const ZoomOut = createIcon('ZoomOut', [
  ['circle', { cx: 10.5, cy: 10.5, r: 7, ...TINT }],
  ['path', { d: 'M15.75 15.75 20.5 20.5' }],
  ['path', { d: 'M7.75 10.5h5.5' }]
])

/** New chat. */
export const NewChat = createIcon('NewChat', [
  [
    'path',
    {
      d: 'M3 8.5A4.5 4.5 0 0 1 7.5 4h9A4.5 4.5 0 0 1 21 8.5v4a4.5 4.5 0 0 1-4.5 4.5H11l-4 3.3a.6.6 0 0 1-1-.5V17A3 3 0 0 1 3 14Z',
      ...TINT
    }
  ],
  ['path', { d: 'M12 7.5v6M9 10.5h6' }]
])

/** A chat, open the chat. */
export const Chat = createIcon('Chat', [
  [
    'path',
    {
      d: 'M3 8.5A4.5 4.5 0 0 1 7.5 4h9A4.5 4.5 0 0 1 21 8.5v4a4.5 4.5 0 0 1-4.5 4.5H11l-4 3.3a.6.6 0 0 1-1-.5V17A3 3 0 0 1 3 14Z',
      ...TINT
    }
  ]
])

/** A review comment on a file. */
export const Comment = createIcon('Comment', [
  [
    'path',
    {
      d: 'M3 8.5A4.5 4.5 0 0 1 7.5 4h9A4.5 4.5 0 0 1 21 8.5v4a4.5 4.5 0 0 1-4.5 4.5H11l-4 3.3a.6.6 0 0 1-1-.5V17A3 3 0 0 1 3 14Z',
      ...TINT
    }
  ],
  ['path', { d: 'M8 8.75h8M8 12.25h5' }]
])

/** Mark up the page for the agent. */
export const Annotate = createIcon('Annotate', [
  ['rect', { x: 3, y: 3, width: 10.5, height: 10.5, rx: 2.25, strokeDasharray: '2.6 2.9' }],
  [
    'path',
    { d: 'M13.5 13.5 16.68 14.2 21.1 18.62A1.75 1.75 0 0 1 18.62 21.1L14.2 16.68Z', ...TINT }
  ],
  ['path', { d: 'M16.68 14.2 14.2 16.68' }]
])

/** SideKick asks you a question. */
export const Question = createIcon('Question', [
  [
    'path',
    {
      d: 'M12 3.5a8.5 8.5 0 1 1-4.2 15.9l-3.4 1a.7.7 0 0 1-.85-.85l1-3.4A8.5 8.5 0 0 1 12 3.5Z',
      ...TINT
    }
  ],
  ['path', { d: 'M9.6 9.7a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2-2.4 3.3M12 16.6h.01' }]
])

/** Attach. */
export const Paperclip = createIcon('Paperclip', [
  [
    'path',
    {
      transform: 'rotate(45 12 12)',
      d: 'M16.5 7.5v8.75a4.5 4.5 0 0 1-9 0V6.25a2.75 2.75 0 0 1 5.5 0v9.5a1.25 1.25 0 0 1-2.5 0V8.5'
    }
  ]
])

/** Attach an image. */
export const ImagePlus = createIcon('ImagePlus', [
  [
    'path',
    { d: 'M6 4h7.5v4.5H20V17a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Z', ...TINT_ONLY }
  ],
  ['path', { d: 'M20.5 12.5V17a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h6.5' }],
  ['circle', { cx: 8.5, cy: 9, r: 1.6 }],
  ['path', { d: 'M3.5 17.5l4.6-4.6a2 2 0 0 1 2.8 0l6.6 6.6M18.5 2.75v5.5M15.75 5.5h5.5' }]
])

/** Dictate. */
export const Mic = createIcon('Mic', [
  ['rect', { x: 9, y: 3, width: 6, height: 11, rx: 3, ...TINT }],
  ['path', { d: 'M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6' }]
])

/** Read aloud. */
export const Speaker = createIcon('Speaker', [
  [
    'path',
    {
      d: 'M4 9.5A1.5 1.5 0 0 1 5.5 8H8l4.3-3.6A1 1 0 0 1 14 5.2v13.6a1 1 0 0 1-1.7.8L8 16H5.5A1.5 1.5 0 0 1 4 14.5Z',
      ...TINT
    }
  ],
  ['path', { d: 'M17.25 9.25a4 4 0 0 1 0 5.5M19.75 6.75a7.5 7.5 0 0 1 0 10.5' }]
])

/** Voice and speech. */
export const AudioLines = createIcon('AudioLines', [
  ['path', { d: 'M3.5 10.5v3M7.5 7v10M12 4v16M16.5 8v8M20.5 10.5v3' }]
])

/** Test the microphone. */
export const Activity = createIcon('Activity', [
  ['path', { d: 'M3 12h3.5l2.5-6.5 4.5 13 2.5-6.5H21' }]
])

/** Shared project notes. */
export const StickyNote = createIcon('StickyNote', [
  [
    'path',
    { d: 'M5.5 3.5h13a2 2 0 0 1 2 2V14l-6.5 6.5H5.5a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z', ...TINT }
  ],
  ['path', { d: 'M20.5 14H16a2 2 0 0 0-2 2v4.5M7.5 8.5h9M7.5 12h5' }]
])

/** Ongoing goal. */
export const Goal = createIcon('Goal', [
  ['circle', { cx: 11, cy: 13, r: 8, ...TINT_ONLY }],
  ['path', { d: 'M12.4 5.12A8 8 0 1 0 18.88 11.6M12 9.12A4 4 0 1 0 14.88 12M11 13h.01M11 13l6-6' }],
  ['path', { d: 'M15.5 4.5v3h3l2.75-2.75h-3V2Z', ...TINT }]
])

/** Plan first. */
export const Plan = createIcon('Plan', [
  [
    'path',
    {
      d: 'M7.5 4.5h9a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3Z',
      ...TINT_ONLY
    }
  ],
  [
    'path',
    { d: 'M8.5 4.5h-1a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3v-11a3 3 0 0 0-3-3h-1' }
  ],
  ['rect', { x: 8.5, y: 2.75, width: 7, height: 3.75, rx: 1.5 }],
  ['path', { d: 'M8 12l1.5 1.5 2.5-2.5M14.25 12.25h1.75M8 16.5l1.5 1.5 2.5-2.5M14.25 16.75h1.75' }]
])

/** The run’s to-do list. */
export const TodoList = createIcon('TodoList', [
  ['rect', { x: 3.5, y: 4, width: 6.5, height: 6.5, rx: 2, ...TINT }],
  ['path', { d: 'M5.1 7.3l1.2 1.2 2.2-2.4M13.5 7.25h7' }],
  ['rect', { x: 3.5, y: 13.5, width: 6.5, height: 6.5, rx: 2 }],
  ['path', { d: 'M13.5 16.75h7' }]
])

/** Research report. */
export const Research = createIcon('Research', [
  [
    'rect',
    { x: 8, y: 2.5, width: 5, height: 10.5, rx: 1.75, transform: 'rotate(-28 10.5 7.75)', ...TINT }
  ],
  ['path', { d: 'M4 21h16M9 21a7 7 0 0 1 5.5-11.2M8.5 17h5' }],
  ['path', { d: 'M14.5 9.8a5.6 5.6 0 0 1 2.9 10.2' }]
])

/** Insert as text, go to the message box. */
export const TextInput = createIcon('TextInput', [
  [
    'path',
    {
      d: 'M5.5 7h13a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3h-13a3 3 0 0 1-3-3v-4a3 3 0 0 1 3-3Z',
      ...TINT_ONLY
    }
  ],
  [
    'path',
    {
      d: 'M10 7H5.5a3 3 0 0 0-3 3v4a3 3 0 0 0 3 3H10M14 7h4.5a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3H14M12 4.5v15M10 4h4M10 20h4'
    }
  ]
])

/** Pasted text. */
export const Paste = createIcon('Paste', [
  [
    'path',
    {
      d: 'M7.5 4.5h9a3 3 0 0 1 3 3v11a3 3 0 0 1-3 3h-9a3 3 0 0 1-3-3v-11a3 3 0 0 1 3-3Z',
      ...TINT_ONLY
    }
  ],
  [
    'path',
    { d: 'M8.5 4.5h-1a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3v-11a3 3 0 0 0-3-3h-1' }
  ],
  ['rect', { x: 8.5, y: 2.75, width: 7, height: 3.75, rx: 1.5 }],
  ['path', { d: 'M8.5 11.5h7M8.5 15h4.5' }]
])

/** Thinking, reasoning level. */
export const Thinking = createIcon('Thinking', [
  ['path', { d: 'M7.5 16a3.5 3.5 0 0 1-.6-6.95A5 5 0 0 1 16.3 7.6 4 4 0 0 1 16.5 16Z', ...TINT }],
  ['circle', { cx: 7, cy: 19.4, r: 1.3 }],
  ['path', { d: 'M4 21.75h.01' }]
])

/** Choose the model (phone). */
export const Sparkles = createIcon('Sparkles', [
  [
    'path',
    {
      d: 'M10.5 3c0.64 4.2 2.8 6.36 7 7c-4.2 0.64 -6.36 2.8 -7 7c-0.64 -4.2 -2.8 -6.36 -7 -7c4.2 -0.64 6.36 -2.8 7 -7Z',
      ...TINT
    }
  ],
  [
    'path',
    {
      d: 'M18.25 15c0.25 1.65 1.1 2.5 2.75 2.75c-1.65 0.25 -2.5 1.1 -2.75 2.75c-0.25 -1.65 -1.1 -2.5 -2.75 -2.75c1.65 -0.25 2.5 -1.1 2.75 -2.75Z',
      ...TINT
    }
  ]
])

/** Skills. */
export const Wand = createIcon('Wand', [
  [
    'rect',
    { x: 7, y: 9.5, width: 3, height: 12, rx: 1.5, transform: 'rotate(45 8.5 15.5)', ...TINT }
  ],
  ['path', { d: 'M9.9 12l2.1 2.1' }],
  [
    'path',
    {
      d: 'M16.5 3.25c0.39 2.55 1.7 3.86 4.25 4.25c-2.55 0.39 -3.86 1.7 -4.25 4.25c-0.39 -2.55 -1.7 -3.86 -4.25 -4.25c2.55 -0.39 3.86 -1.7 4.25 -4.25Z',
      ...TINT
    }
  ],
  ['path', { d: 'M20.5 14h.01M10.5 3.5h.01' }]
])

/** Summarizing earlier messages. */
export const Compact = createIcon('Compact', [
  [
    'path',
    { d: 'M12 2.5v5M9.5 5 12 7.5 14.5 5M12 21.5v-5M9.5 19l2.5-2.5 2.5 2.5M5 10.5h14M5 13.5h14' }
  ]
])

/** A file. */
export const File = createIcon('File', [
  ['path', { d: 'M14 2.75H7.5a3 3 0 0 0-3 3v12.5a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3V8.25Z', ...TINT }],
  ['path', { d: 'M14 2.75v3.5a2 2 0 0 0 2 2h3.5' }]
])

/** Read a file, a document. */
export const FileText = createIcon('FileText', [
  ['path', { d: 'M14 2.75H7.5a3 3 0 0 0-3 3v12.5a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3V8.25Z', ...TINT }],
  ['path', { d: 'M14 2.75v3.5a2 2 0 0 0 2 2h3.5' }],
  ['path', { d: 'M8.5 13h7M8.5 16.5h4.5' }]
])

/** A code file. */
export const FileCode = createIcon('FileCode', [
  ['path', { d: 'M14 2.75H7.5a3 3 0 0 0-3 3v12.5a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3V8.25Z', ...TINT }],
  ['path', { d: 'M14 2.75v3.5a2 2 0 0 0 2 2h3.5' }],
  ['path', { d: 'M10 12.25l-2.25 2.25L10 16.75M14 12.25l2.25 2.25L14 16.75' }]
])

/** Files changed in this reply. */
export const FileDiff = createIcon('FileDiff', [
  ['path', { d: 'M14 2.75H7.5a3 3 0 0 0-3 3v12.5a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3V8.25Z', ...TINT }],
  ['path', { d: 'M14 2.75v3.5a2 2 0 0 0 2 2h3.5' }],
  ['path', { d: 'M12 10.25v5M9.5 12.75h5M9.5 17.75h5' }]
])

/** Export the chat as Markdown. */
export const FileDown = createIcon('FileDown', [
  ['path', { d: 'M14 2.75H7.5a3 3 0 0 0-3 3v12.5a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3V8.25Z', ...TINT }],
  ['path', { d: 'M14 2.75v3.5a2 2 0 0 0 2 2h3.5' }],
  ['path', { d: 'M12 11v6.5M9.25 14.75 12 17.5l2.75-2.75' }]
])

/** Import a bookmarks file. */
export const FileUp = createIcon('FileUp', [
  ['path', { d: 'M14 2.75H7.5a3 3 0 0 0-3 3v12.5a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3V8.25Z', ...TINT }],
  ['path', { d: 'M14 2.75v3.5a2 2 0 0 0 2 2h3.5' }],
  ['path', { d: 'M12 17.5V11M9.25 13.75 12 11l2.75 2.75' }]
])

/** Create a file. */
export const FilePlus = createIcon('FilePlus', [
  ['path', { d: 'M14 2.75H7.5a3 3 0 0 0-3 3v12.5a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3V8.25Z', ...TINT }],
  ['path', { d: 'M14 2.75v3.5a2 2 0 0 0 2 2h3.5' }],
  ['path', { d: 'M12 11.5v6M9 14.5h6' }]
])

/** Edit a file. */
export const FileEdit = createIcon('FileEdit', [
  ['path', { d: 'M19.5 9.5V8.25L14 2.75H7.5a3 3 0 0 0-3 3v12.5a3 3 0 0 0 3 3H10' }],
  ['path', { d: 'M14 2.75v3.5a2 2 0 0 0 2 2h3.5' }],
  [
    'path',
    { d: 'M12.25 20.75 12.78 17.74 17.37 13.15A1.75 1.75 0 0 1 19.85 15.63L15.26 20.22Z', ...TINT }
  ]
])

/** Several files. */
export const Files = createIcon('Files', [
  ['path', { d: 'M8 4.5V4a1.5 1.5 0 0 1 1.5-1.5h6l5 5V17a1.5 1.5 0 0 1-1.5 1.5H18' }],
  [
    'path',
    {
      d: 'M12 6.5H6A2.5 2.5 0 0 0 3.5 9v10A2.5 2.5 0 0 0 6 21.5h7a2.5 2.5 0 0 0 2.5-2.5v-9Z',
      ...TINT
    }
  ],
  ['path', { d: 'M12 6.5v2A1.5 1.5 0 0 0 13.5 10h2' }]
])

/** A folder, a project. */
export const Folder = createIcon('Folder', [
  [
    'path',
    {
      d: 'M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6a2 2 0 0 1 1.5.7l1.2 1.4a2 2 0 0 0 1.5.7h5.2A2.5 2.5 0 0 1 21 10.3v7.2a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5Z',
      ...TINT
    }
  ]
])

/** Project folder, show in file manager. */
export const FolderOpen = createIcon('FolderOpen', [
  [
    'path',
    {
      d: 'M5 19.5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h3.6a2 2 0 0 1 1.5.7l1.2 1.4a2 2 0 0 0 1.5.7H17a2 2 0 0 1 2 2V11'
    }
  ],
  [
    'path',
    {
      d: 'M5 19.5h12.4a2 2 0 0 0 1.9-1.4l1.6-5A1.5 1.5 0 0 0 19.5 11H8.6a2 2 0 0 0-1.9 1.4Z',
      ...TINT
    }
  ]
])

/** Open a project, add a folder. */
export const FolderPlus = createIcon('FolderPlus', [
  [
    'path',
    {
      d: 'M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6a2 2 0 0 1 1.5.7l1.2 1.4a2 2 0 0 0 1.5.7h5.2A2.5 2.5 0 0 1 21 10.3v7.2a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5Z',
      ...TINT
    }
  ],
  ['path', { d: 'M12 10.5v6M9 13.5h6' }]
])

/** Remove from the project. */
export const FolderMinus = createIcon('FolderMinus', [
  [
    'path',
    {
      d: 'M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6a2 2 0 0 1 1.5.7l1.2 1.4a2 2 0 0 0 1.5.7h5.2A2.5 2.5 0 0 1 21 10.3v7.2a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5Z',
      ...TINT
    }
  ],
  ['path', { d: 'M9 13.5h6' }]
])

/** Move a chat to a project. */
export const FolderMove = createIcon('FolderMove', [
  [
    'path',
    {
      d: 'M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6a2 2 0 0 1 1.5.7l1.2 1.4a2 2 0 0 0 1.5.7h5.2A2.5 2.5 0 0 1 21 10.3v7.2a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5Z',
      ...TINT
    }
  ],
  ['path', { d: 'M8 13.5h7.5M13 11l2.5 2.5L13 16' }]
])

/** Search files. */
export const FolderSearch = createIcon('FolderSearch', [
  [
    'path',
    {
      d: 'M3 7.5A2.5 2.5 0 0 1 5.5 5h3.6a2 2 0 0 1 1.5.7l1.2 1.4a2 2 0 0 0 1.5.7h5.2A2.5 2.5 0 0 1 21 10.3v7.2a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5Z',
      ...TINT
    }
  ],
  ['circle', { cx: 11.25, cy: 13.25, r: 2.75 }],
  ['path', { d: 'M13.25 15.25 15.5 17.5' }]
])

/** The Files panel. */
export const FolderTree = createIcon('FolderTree', [
  ['rect', { x: 3, y: 3, width: 8, height: 6, rx: 2, ...TINT }],
  ['path', { d: 'M7 9v8.25a1.5 1.5 0 0 0 1.5 1.5H12M7 12.25h5' }],
  ['rect', { x: 12.5, y: 9.75, width: 8.5, height: 5, rx: 1.75, ...TINT }],
  ['rect', { x: 12.5, y: 16.25, width: 8.5, height: 5, rx: 1.75, ...TINT }]
])

/** A chat in its own worktree. */
export const Worktree = createIcon('Worktree', [
  [
    'path',
    {
      d: 'M3 9.5A2.5 2.5 0 0 1 5.5 7h2.6a2 2 0 0 1 1.5.7l1 1.1a2 2 0 0 0 1.5.7h6.4A2.5 2.5 0 0 1 21 12v6a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18Z',
      ...TINT
    }
  ],
  ['path', { d: 'M17 9.5V5.5' }],
  ['path', { d: 'M17 7.4c-1.9 0-3.2-1.2-3.4-3.1 1.9 0 3.2 1.2 3.4 3.1Z', ...TINT }],
  ['path', { d: 'M17 6.2c.2-1.9 1.5-3.1 3.4-3.1-.2 1.9-1.5 3.1-3.4 3.1Z', ...TINT }]
])

/** Archive a chat. */
export const Archive = createIcon('Archive', [
  ['rect', { x: 2.5, y: 4, width: 19, height: 5, rx: 1.5, ...TINT }],
  ['path', { d: 'M4.5 9h15v8.5a2.5 2.5 0 0 1-2.5 2.5H7a2.5 2.5 0 0 1-2.5-2.5Z', ...TINT }],
  ['path', { d: 'M10 13h4' }]
])

/** Put a chat back in the list. */
export const ArchiveRestore = createIcon('ArchiveRestore', [
  ['rect', { x: 2.5, y: 4, width: 19, height: 5, rx: 1.5, ...TINT }],
  ['path', { d: 'M4.5 9h15v8.5a2.5 2.5 0 0 1-2.5 2.5H7a2.5 2.5 0 0 1-2.5-2.5Z', ...TINT }],
  ['path', { d: 'M12 17.5V12.5M9.75 14.75 12 12.5l2.25 2.25' }]
])

/** Results from other chats. */
export const Inbox = createIcon('Inbox', [
  [
    'path',
    {
      d: 'M3 13.5 5.4 6.3A2 2 0 0 1 7.3 5h9.4a2 2 0 0 1 1.9 1.3L21 13.5V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
      ...TINT
    }
  ],
  ['path', { d: 'M3 13.5h4.5l1.5 2.5h6l1.5-2.5H21' }]
])

/** Save the support report. */
export const Download = createIcon('Download', [
  [
    'path',
    {
      d: 'M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5M4 15.5v2A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5v-2'
    }
  ]
])

/** Import bookmarks and history. */
export const Import = createIcon('Import', [
  [
    'path',
    {
      d: 'M6 6.5h12A2.5 2.5 0 0 1 20.5 9v8.5A2.5 2.5 0 0 1 18 20H6a2.5 2.5 0 0 1-2.5-2.5V9A2.5 2.5 0 0 1 6 6.5Z',
      ...TINT_ONLY
    }
  ],
  [
    'path',
    {
      d: 'M8 6.5H6A2.5 2.5 0 0 0 3.5 9v8.5A2.5 2.5 0 0 0 6 20h12a2.5 2.5 0 0 0 2.5-2.5V9A2.5 2.5 0 0 0 18 6.5h-2M12 3v10.5M8.5 10l3.5 3.5 3.5-3.5'
    }
  ]
])

/** Your browser library. */
export const Library = createIcon('Library', [
  ['rect', { x: 3.5, y: 4, width: 4.5, height: 16.5, rx: 1.25, ...TINT }],
  ['rect', { x: 9.5, y: 6.5, width: 4.5, height: 14, rx: 1.25, ...TINT }],
  [
    'rect',
    {
      x: 15.25,
      y: 5.75,
      width: 4.5,
      height: 14,
      rx: 1.25,
      transform: 'rotate(-14 17.5 12.75)',
      ...TINT
    }
  ]
])

/** A bookmark. */
export const Bookmark = createIcon('Bookmark', [
  [
    'path',
    {
      d: 'M6.5 5.5A2.5 2.5 0 0 1 9 3h6a2.5 2.5 0 0 1 2.5 2.5v14.1a.7.7 0 0 1-1.1.6L12 17l-4.4 3.2a.7.7 0 0 1-1.1-.6Z',
      ...TINT
    }
  ]
])

/** History, chats by date. */
export const History = createIcon('History', [
  ['path', { d: 'M4 12a8 8 0 1 0 2.34-5.66L4 8.5M4 4v4.5h4.5M12 8v4.5l3 1.75' }]
])

/** Delete, remove. */
export const Trash = createIcon('Trash', [
  [
    'path',
    { d: 'M5.5 6.5l.9 12.1a2.5 2.5 0 0 0 2.5 2.4h6.2a2.5 2.5 0 0 0 2.5-2.4l.9-12.1Z', ...TINT }
  ],
  [
    'path',
    {
      d: 'M3.5 6.5h17M9.5 6.5V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 14.5 5v1.5M10 10.5v6M14 10.5v6'
    }
  ]
])

/** Rename, edit. */
export const Pencil = createIcon('Pencil', [
  [
    'path',
    {
      d: 'M15.4 4.6a2.6 2.6 0 0 1 3.7 3.7L8.2 19.2a2 2 0 0 1-.9.5L4 20.6l.9-3.3a2 2 0 0 1 .5-.9Z',
      ...TINT
    }
  ],
  ['path', { d: 'M13.5 6.5l4 4' }]
])

/** Writing the reply. */
export const PenLine = createIcon('PenLine', [
  ['path', { d: 'M16.6 3.4a2.2 2.2 0 0 1 3.1 3.1L11 15.2l-3.4.9.9-3.4Z', ...TINT }],
  ['path', { d: 'M15 5l3.1 3.1M3.5 20.5c1.4-1.3 2.6-1.3 3.8 0s2.6 1.3 3.8 0 2.6-1.3 3.8 0' }]
])

/** Copy. */
export const Copy = createIcon('Copy', [
  [
    'path',
    { d: 'M8 7.5V6a2.5 2.5 0 0 1 2.5-2.5H18A2.5 2.5 0 0 1 20.5 6v7.5A2.5 2.5 0 0 1 18 16h-1.5' }
  ],
  ['rect', { x: 3.5, y: 8, width: 13, height: 12.5, rx: 2.5, ...TINT }]
])

/** Helper agents, the Agent settings. */
export const Bot = createIcon('Bot', [
  ['path', { d: 'M12 7.5V5' }],
  ['circle', { cx: 12, cy: 3.25, r: 1.9, ...SOLID }],
  ['rect', { x: 3.5, y: 7.5, width: 17, height: 13, rx: 4.5, ...TINT }],
  ['path', { d: 'M1.75 12.5v3M22.25 12.5v3' }],
  [
    'path',
    {
      fillRule: 'evenodd',
      d: 'M6.4 10.75h11.2a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2H6.4a2 2 0 0 1-2-2v-1a2 2 0 0 1 2-2Zm1.4 1.25h2.6v2.5H7.8Zm5.8 0h2.6v2.5h-2.6Z',
      ...SOLID
    }
  ]
])

/** Chats this chat started. */
export const ChatFamily = createIcon('ChatFamily', [
  [
    'path',
    {
      d: 'M3 6A3 3 0 0 1 6 3h5.5a3 3 0 0 1 3 3v2a3 3 0 0 1-3 3H8.5l-2.6 2a.5.5 0 0 1-.8-.4V10.8A3 3 0 0 1 3 8Z',
      ...TINT
    }
  ],
  ['path', { d: 'M9 11v4.25a2 2 0 0 0 2 2h1' }],
  [
    'path',
    {
      d: 'M15 13.5h3a3 3 0 0 1 3 3v1.5a3 3 0 0 1-2 2.83v1.27a.5.5 0 0 1-.8.4l-2.1-1.5H15a3 3 0 0 1-3-3v-1.5a3 3 0 0 1 3-3Z',
      ...TINT
    }
  ]
])

/** Waiting for you, approvals. */
export const Hand = createIcon('Hand', [
  [
    'path',
    {
      d: 'M8 15V5.75a1.5 1.5 0 0 1 3 0V4.5a1.5 1.5 0 0 1 3 0V6a1.5 1.5 0 0 1 3 0v3.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-1.3a6 6 0 0 1-4.7-2.3l-3-3.8a1.5 1.5 0 0 1 2.3-1.9Z',
      ...TINT
    }
  ],
  ['path', { d: 'M11 5.75V11M14 6v4.5M17 9.5V11' }]
])

/** Tool calls. */
export const Wrench = createIcon('Wrench', [
  [
    'path',
    {
      d: 'M14.6 6.4a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.5-3.5a5.75 5.75 0 0 1-7.6 7.6l-6.4 6.4a2.1 2.1 0 0 1-3-3l6.4-6.4a5.75 5.75 0 0 1 7.6-7.6Z',
      ...TINT
    }
  ]
])

/** Connectors (MCP), integrations. */
export const Plug = createIcon('Plug', [
  ['path', { d: 'M9 2.75V7M15 2.75V7' }],
  ['path', { d: 'M5.5 7h13v4.5a5 5 0 0 1-5 5h-3a5 5 0 0 1-5-5Z', ...TINT }],
  ['path', { d: 'M12 16.5v2a2.5 2.5 0 0 0 2.5 2.5H17' }]
])

/** Providers. */
export const Server = createIcon('Server', [
  ['rect', { x: 3.5, y: 3.5, width: 17, height: 7.5, rx: 2.5, ...TINT }],
  ['rect', { x: 3.5, y: 13, width: 17, height: 7.5, rx: 2.5, ...TINT }],
  ['path', { d: 'M7.5 7.25h.01M7.5 16.75h.01M11.5 7.25h5M11.5 16.75h5' }]
])

/** Settings. */
export const Settings = createIcon('Settings', [
  [
    'path',
    {
      d: 'M10.18 4.98L10.39 2.38A9.75 9.75 0 0 1 13.61 2.38L13.82 4.98A7.25 7.25 0 0 1 15.68 5.75L15.68 5.75L17.66 4.06A9.75 9.75 0 0 1 19.94 6.34L18.25 8.32A7.25 7.25 0 0 1 19.02 10.18L19.02 10.18L21.62 10.39A9.75 9.75 0 0 1 21.62 13.61L19.02 13.82A7.25 7.25 0 0 1 18.25 15.68L18.25 15.68L19.94 17.66A9.75 9.75 0 0 1 17.66 19.94L15.68 18.25A7.25 7.25 0 0 1 13.82 19.02L13.82 19.02L13.61 21.62A9.75 9.75 0 0 1 10.39 21.62L10.18 19.02A7.25 7.25 0 0 1 8.32 18.25L8.32 18.25L6.34 19.94A9.75 9.75 0 0 1 4.06 17.66L5.75 15.68A7.25 7.25 0 0 1 4.98 13.82L4.98 13.82L2.38 13.61A9.75 9.75 0 0 1 2.38 10.39L4.98 10.18A7.25 7.25 0 0 1 5.75 8.32L5.75 8.32L4.06 6.34A9.75 9.75 0 0 1 6.34 4.06L8.32 5.75A7.25 7.25 0 0 1 10.18 4.98Z',
      ...TINT
    }
  ],
  ['circle', { cx: 12, cy: 12, r: 3 }]
])

/** Model options, manage worktrees. */
export const Sliders = createIcon('Sliders', [
  ['path', { d: 'M3.5 8h7.5M17 8h3.5M3.5 16h3.5M13 16h7.5' }],
  ['circle', { cx: 14, cy: 8, r: 3, ...TINT }],
  ['circle', { cx: 10, cy: 16, r: 3, ...TINT }]
])

/** Credentials. */
export const Key = createIcon('Key', [
  ['circle', { cx: 8, cy: 15.5, r: 4.75, ...TINT }],
  ['circle', { cx: 7, cy: 16.5, r: 1.2 }],
  ['path', { d: 'M11.4 12.1 19.5 4M15.75 7.75l2.5 2.5M18.25 5.25l2 2' }]
])

/** Private, stays on this computer. */
export const Lock = createIcon('Lock', [
  ['path', { d: 'M7.5 10.5V8a4.5 4.5 0 0 1 9 0v2.5' }],
  ['rect', { x: 4.5, y: 10.5, width: 15, height: 10.5, rx: 3, ...TINT }],
  ['path', { d: 'M12 14.75v2.5' }]
])

/** Full access. */
export const Unlocked = createIcon('Unlocked', [
  ['path', { d: 'M7.5 10.5V8a4.5 4.5 0 0 1 8.75-1.5' }],
  ['rect', { x: 4.5, y: 10.5, width: 15, height: 10.5, rx: 3, ...TINT }],
  ['path', { d: 'M12 14.75v2.5' }]
])

/** Ask for sensitive actions, permissions. */
export const ShieldCheck = createIcon('ShieldCheck', [
  [
    'path',
    {
      d: 'M12 2.75 5.1 5.3a1.2 1.2 0 0 0-.8 1.12v4.95c0 4.4 3.05 8.1 7.25 9.75a1.2 1.2 0 0 0 .9 0c4.2-1.65 7.25-5.35 7.25-9.75V6.42a1.2 1.2 0 0 0-.8-1.12Z',
      ...TINT
    }
  ],
  ['path', { d: 'M8.75 11.75 11 14l4.25-4.5' }]
])

/** Ask before every change. */
export const ShieldQuestion = createIcon('ShieldQuestion', [
  [
    'path',
    {
      d: 'M12 2.75 5.1 5.3a1.2 1.2 0 0 0-.8 1.12v4.95c0 4.4 3.05 8.1 7.25 9.75a1.2 1.2 0 0 0 .9 0c4.2-1.65 7.25-5.35 7.25-9.75V6.42a1.2 1.2 0 0 0-.8-1.12Z',
      ...TINT
    }
  ],
  ['path', { d: 'M9.75 9.2a2.35 2.35 0 0 1 4.5.9c0 1.5-2.25 1.8-2.25 3M12 16h.01' }]
])

/** Needs your check, sign-in alerts. */
export const ShieldAlert = createIcon('ShieldAlert', [
  [
    'path',
    {
      d: 'M12 2.75 5.1 5.3a1.2 1.2 0 0 0-.8 1.12v4.95c0 4.4 3.05 8.1 7.25 9.75a1.2 1.2 0 0 0 .9 0c4.2-1.65 7.25-5.35 7.25-9.75V6.42a1.2 1.2 0 0 0-.8-1.12Z',
      ...TINT
    }
  ],
  ['path', { d: 'M12 7.75v4.5M12 15.75h.01' }]
])

/** Tokens the model generated. */
export const Coins = createIcon('Coins', [
  ['path', { d: 'M15 9A6 6 0 1 0 9 15' }],
  ['circle', { cx: 15, cy: 15, r: 6, ...TINT }],
  ['circle', { cx: 15, cy: 15, r: 2.75 }]
])

/** Context in use, chats at once. */
export const Layers = createIcon('Layers', [
  [
    'path',
    {
      d: 'M11.1 3.4a2 2 0 0 1 1.8 0l7.6 3.8a.9.9 0 0 1 0 1.6l-7.6 3.8a2 2 0 0 1-1.8 0L3.5 8.8a.9.9 0 0 1 0-1.6Z',
      ...TINT
    }
  ],
  [
    'path',
    { d: 'M3.5 12.2l7.6 3.8a2 2 0 0 0 1.8 0l7.6-3.8M3.5 16.2l7.6 3.8a2 2 0 0 0 1.8 0l7.6-3.8' }
  ]
])

/** Time since you sent it. */
export const Timer = createIcon('Timer', [
  ['circle', { cx: 12, cy: 13.5, r: 7.5, ...TINT }],
  ['path', { d: 'M10 2.5h4M12 2.5V6M12 13.5V10M18.5 6.5l1.25-1.25' }]
])

/** Speed, run now. */
export const Zap = createIcon('Zap', [
  [
    'path',
    {
      d: 'M13.2 2.6 4.6 13.2a.8.8 0 0 0 .6 1.3H11l-1.2 6.9a.5.5 0 0 0 .9.4l8.6-10.6a.8.8 0 0 0-.6-1.3H13l1.2-6.9a.5.5 0 0 0-1-.4Z',
      ...TINT
    }
  ]
])

/** Waiting, how long it took. */
export const Clock = createIcon('Clock', [
  ['circle', { cx: 12, cy: 12, r: 9.5, ...TINT }],
  ['path', { d: 'M12 7.5V12l3 2' }]
])

/** Schedules. */
export const AlarmClock = createIcon('AlarmClock', [
  ['circle', { cx: 12, cy: 13, r: 7, ...TINT }],
  ['path', { d: 'M12 10v3.25l2 1.5' }],
  ['path', { d: 'M3.2 8.6a3.3 3.3 0 0 1 4.9-4.4Z', ...TINT }],
  ['path', { d: 'M20.8 8.6a3.3 3.3 0 0 0-4.9-4.4Z', ...TINT }],
  ['path', { d: 'M7.2 18.8 5.5 20.5M16.8 18.8l1.7 1.7' }]
])

/** Planning. */
export const Route = createIcon('Route', [
  ['circle', { cx: 5.5, cy: 18.5, r: 2.25, ...TINT }],
  ['path', { d: 'M9 18.5h6a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h4', strokeDasharray: '0 3.1' }],
  ['path', { d: 'M16.5 3v8' }],
  ['path', { d: 'M16.5 3.5H21l-1.5 2 1.5 2h-4.5Z', ...TINT }]
])

/** Local network. */
export const Router = createIcon('Router', [
  ['rect', { x: 3, y: 12.5, width: 18, height: 7.5, rx: 2.5, ...TINT }],
  [
    'path',
    {
      d: 'M7 16.25h.01M10.5 16.25h.01M17 12.5V9.5M14.4 6.9a3.7 3.7 0 0 1 5.2 0M12.4 4.6a6.5 6.5 0 0 1 9.2 0'
    }
  ]
])

/** Where commands run. */
export const Container = createIcon('Container', [
  ['rect', { x: 2.75, y: 6, width: 18.5, height: 12, rx: 2, ...TINT }],
  ['path', { d: 'M7.5 9.5v5M12 9.5v5M16.5 9.5v5' }]
])

/** Keep working after the window closes. */
export const AppWindow = createIcon('AppWindow', [
  ['rect', { x: 2.75, y: 4, width: 18.5, height: 16, rx: 3.5, ...TINT }],
  ['path', { d: 'M2.75 9h18.5M6.25 6.5h.01M8.75 6.5h.01' }]
])

/** Computer use. */
export const Click = createIcon('Click', [
  ['path', { d: 'M10 10l9.6 3.4a.6.6 0 0 1 .05 1.1l-4 1.8-1.8 4a.6.6 0 0 1-1.1-.05Z', ...TINT }],
  ['path', { d: 'M6.75 3.5l.6 2.1M3.5 6.75l2.1.6M3.6 11.5l1.8-1.1M11.5 3.6l-1.1 1.8' }]
])

/** Use your own Chrome. */
export const Chrome = createIcon('Chrome', [
  ['circle', { cx: 12, cy: 12, r: 9.5, ...TINT }],
  ['circle', { cx: 12, cy: 12, r: 3.5 }],
  ['path', { d: 'M12 8.5h8.29M8.97 13.75 4.82 6.57M15.03 13.75 10.88 20.93' }]
])

/** Location. */
export const MapPin = createIcon('MapPin', [
  ['path', { d: 'M12 21.5c-.6 0-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-5.9 11-6.5 11Z', ...TINT }],
  ['circle', { cx: 12, cy: 10.5, r: 2.25 }]
])

/** A map in a reply. */
export const FoldedMap = createIcon('FoldedMap', [
  [
    'path',
    {
      d: 'M3.5 6.7a1 1 0 0 1 .6-.9l4.4-2a2 2 0 0 1 1.6 0l3.8 1.8a2 2 0 0 0 1.6 0l3.6-1.6a1 1 0 0 1 1.4.9v11.4a1 1 0 0 1-.6.9l-4.4 2a2 2 0 0 1-1.6 0l-3.8-1.8a2 2 0 0 0-1.6 0l-3.6 1.6a1 1 0 0 1-1.4-.9Z',
      ...TINT
    }
  ],
  ['path', { d: 'M9.3 3.9v13.6M14.7 6.5v13.6' }]
])

/** Support. */
export const LifeBuoy = createIcon('LifeBuoy', [
  [
    'path',
    {
      fillRule: 'evenodd',
      d: 'M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Zm0 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
      ...TINT
    }
  ],
  ['path', { d: 'M5.6 5.6l3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6' }]
])

/** Appearance. */
export const Palette = createIcon('Palette', [
  [
    'path',
    {
      d: 'M12 3a9 9 0 1 0 0 18c1.1 0 1.9-.9 1.9-2 0-.5-.2-1-.5-1.4-.3-.3-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.2A4.9 4.9 0 0 0 22 9.6C22 5.9 17.5 3 12 3Z',
      ...TINT
    }
  ],
  ['circle', { cx: 7.25, cy: 12.25, r: 1.5, ...SOLID }],
  ['circle', { cx: 8.75, cy: 7.75, r: 1.5, ...SOLID }],
  ['circle', { cx: 13.5, cy: 6.5, r: 1.5, ...SOLID }],
  ['circle', { cx: 17.5, cy: 9.25, r: 1.5, ...SOLID }]
])

/** Text size. */
export const TextSize = createIcon('TextSize', [
  ['path', { d: 'M3 19.5 8.25 5h.5l5.25 14.5M4.75 14.5h7.5M21 13.25v6.25' }],
  ['circle', { cx: 18.25, cy: 16.75, r: 2.75, ...TINT }]
])

/** Notifications. */
export const Bell = createIcon('Bell', [
  [
    'path',
    {
      d: 'M5.6 17.5h12.8a1 1 0 0 0 .8-1.6L18 14.4V10.5a6 6 0 0 0-12 0v3.9l-1.2 1.5a1 1 0 0 0 .8 1.6Z',
      ...TINT
    }
  ],
  ['path', { d: 'M10 20.5a2.2 2.2 0 0 0 4 0M12 4.5V3' }]
])

/** Notifications muted. */
export const BellSleep = createIcon('BellSleep', [
  [
    'path',
    {
      d: 'M4.1 18.5h11.8a1 1 0 0 0 .8-1.6l-1.2-1.5v-3.7a5.5 5.5 0 0 0-11 0v3.7l-1.2 1.5a1 1 0 0 0 .8 1.6Z',
      ...TINT
    }
  ],
  ['path', { d: 'M8 21.25a2 2 0 0 0 4 0M15.5 3h4.5l-4.5 5.25H20' }]
])

/** Pin a chat or project. */
export const Pin = createIcon('Pin', [
  [
    'path',
    {
      d: 'M9 3.5h6a1 1 0 0 1 1 1V5a1.5 1.5 0 0 1-1.5 1.5v4l2.6 2.3a1.5 1.5 0 0 1 .4 1.1v.6a1 1 0 0 1-1 1H7.5a1 1 0 0 1-1-1v-.6a1.5 1.5 0 0 1 .4-1.1l2.6-2.3v-4A1.5 1.5 0 0 1 8 5v-.5a1 1 0 0 1 1-1Z',
      ...TINT
    }
  ],
  ['path', { d: 'M12 15.5V21' }]
])

/** Unpin. */
export const PinOff = createIcon('PinOff', [
  [
    'path',
    {
      d: 'M9 3.5h6a1 1 0 0 1 1 1V5a1.5 1.5 0 0 1-1.5 1.5v4l2.6 2.3a1.5 1.5 0 0 1 .4 1.1v.6a1 1 0 0 1-1 1H7.5a1 1 0 0 1-1-1v-.6a1.5 1.5 0 0 1 .4-1.1l2.6-2.3v-4A1.5 1.5 0 0 1 8 5v-.5a1 1 0 0 1 1-1Z',
      ...TINT
    }
  ],
  ['path', { d: 'M12 15.5V21M3.5 3.5l17 17' }]
])

/** Make primary. */
export const Star = createIcon('Star', [
  [
    'path',
    {
      d: 'M12 2.85L14.65 8.96L21.27 9.59L16.28 13.99L17.73 20.49L12 17.1L6.27 20.49L7.72 13.99L2.73 9.59L9.35 8.96Z',
      ...TINT
    }
  ]
])

/** Show. */
export const Eye = createIcon('Eye', [
  [
    'path',
    {
      d: 'M2.5 12c2.1-4.2 5.5-6.5 9.5-6.5s7.4 2.3 9.5 6.5c-2.1 4.2-5.5 6.5-9.5 6.5S4.6 16.2 2.5 12Z',
      ...TINT
    }
  ],
  ['circle', { cx: 12, cy: 12, r: 3.25 }]
])

/** Hide. */
export const EyeClosed = createIcon('EyeClosed', [
  [
    'path',
    {
      d: 'M3 9.5c2.2 3.1 5.3 4.75 9 4.75S18.8 12.6 21 9.5M5.9 12.9 4.4 15.1M9.9 14.1l-.7 2.5M14.1 14.1l.7 2.5M18.1 12.9l1.5 2.2'
    }
  ]
])

/** Keyboard shortcuts. */
export const Keyboard = createIcon('Keyboard', [
  ['rect', { x: 2.5, y: 5.5, width: 19, height: 13, rx: 3, ...TINT }],
  [
    'path',
    { d: 'M6.5 9.5h.01M10 9.5h.01M14 9.5h.01M17.5 9.5h.01M6.5 14.5h.01M17.5 14.5h.01M10 14.5h4' }
  ]
])

/** Username. */
export const User = createIcon('User', [
  ['circle', { cx: 12, cy: 8, r: 4, ...TINT }],
  ['path', { d: 'M4.5 20.5a7.5 7.5 0 0 1 15 0Z', ...TINT }]
])

/** The browser, web pages. */
export const Globe = createIcon('Globe', [
  ['circle', { cx: 12, cy: 12, r: 9.5, ...TINT }],
  ['ellipse', { cx: 12, cy: 12, rx: 3.75, ry: 9 }],
  ['path', { d: 'M3 12h18' }]
])

/** Browser tools. */
export const Puzzle = createIcon('Puzzle', [
  [
    'path',
    {
      d: 'M5 7.5A1.5 1.5 0 0 1 6.5 6H9a.5.5 0 0 0 .5-.5V5a2.5 2.5 0 0 1 5 0v.5a.5.5 0 0 0 .5.5h2.5A1.5 1.5 0 0 1 19 7.5V10a.5.5 0 0 1-.5.5H18a2.5 2.5 0 0 0 0 5h.5a.5.5 0 0 1 .5.5v2.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18.5Z',
      ...TINT
    }
  ]
])

/** Print the page. */
export const Printer = createIcon('Printer', [
  [
    'path',
    { d: 'M5 8.5h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2Z', ...TINT_ONLY }
  ],
  [
    'path',
    {
      d: 'M7 8.5V4a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v4.5M7 17.5H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2M17 11.5h.01'
    }
  ],
  ['rect', { x: 7, y: 14, width: 10, height: 7, rx: 1 }]
])

/** Device size. */
export const Devices = createIcon('Devices', [
  [
    'path',
    {
      d: 'M17.5 8V6A2.5 2.5 0 0 0 15 3.5H5A2.5 2.5 0 0 0 2.5 6v7A2.5 2.5 0 0 0 5 15.5h7M8 20h4M10 15.5V20'
    }
  ],
  ['rect', { x: 15, y: 10, width: 6.5, height: 11, rx: 1.75, ...TINT }]
])

/** Open on the desktop. */
export const Monitor = createIcon('Monitor', [
  ['rect', { x: 2.75, y: 3.5, width: 18.5, height: 12.5, rx: 3, ...TINT }],
  ['path', { d: 'M12 16v4M8 20.5h8' }]
])

/** Page needs your look. */
export const MonitorEye = createIcon('MonitorEye', [
  ['rect', { x: 2.75, y: 3.5, width: 18.5, height: 12.5, rx: 3, ...TINT }],
  [
    'path',
    {
      d: 'M12 16v4M8 20.5h8M7.5 9.75c1.2-1.9 2.7-2.75 4.5-2.75s3.3.85 4.5 2.75c-1.2 1.9-2.7 2.75-4.5 2.75S8.7 11.65 7.5 9.75ZM12 9.75h.01'
    }
  ]
])

/** Last browser action. */
export const Pointer = createIcon('Pointer', [
  [
    'path',
    {
      d: 'M4.75 3.6l14.6 5.5a.7.7 0 0 1 0 1.3l-5.9 2.2a1.5 1.5 0 0 0-.9.9l-2.2 5.9a.7.7 0 0 1-1.3 0L3.6 4.75a.9.9 0 0 1 1.15-1.15Z',
      ...TINT
    }
  ]
])

/** Where the agent clicked. */
export const PointerSolid = createIcon('PointerSolid', [
  [
    'path',
    {
      d: 'M4.75 3.6l14.6 5.5a.7.7 0 0 1 0 1.3l-5.9 2.2a1.5 1.5 0 0 0-.9.9l-2.2 5.9a.7.7 0 0 1-1.3 0L3.6 4.75a.9.9 0 0 1 1.15-1.15Z',
      ...SOLID_OUTLINED
    }
  ]
])

/** Terminal, commands. */
export const Terminal = createIcon('Terminal', [
  ['rect', { x: 2.75, y: 4, width: 18.5, height: 16, rx: 3.5, ...TINT }],
  ['path', { d: 'M7.5 9.5l3 2.5-3 2.5M13 15h3.5' }]
])

/** Artifacts, code. */
export const Code = createIcon('Code', [['path', { d: 'M8 7 3 12l5 5M16 7l5 5-5 5M14 4.5l-4 15' }]])

/** Your phone. */
export const Phone = createIcon('Phone', [
  ['rect', { x: 6, y: 2.5, width: 12, height: 19, rx: 3, ...TINT }],
  ['path', { d: 'M10.5 5.5h3M12 18.25h.01' }]
])

/** Forget this phone. */
export const Unlink = createIcon('Unlink', [
  [
    'path',
    {
      d: 'M17.8 12.7l1.9-1.9a3.9 3.9 0 0 0-5.5-5.5l-1.9 1.9M6.2 11.3l-1.9 1.9a3.9 3.9 0 0 0 5.5 5.5l1.9-1.9M8 3v2.5M3 8h2.5M16 21v-2.5M21 16h-2.5'
    }
  ]
])

/** Screenshot, camera. */
export const Camera = createIcon('Camera', [
  [
    'path',
    {
      d: 'M3 8.75A2.75 2.75 0 0 1 5.75 6h1.6l1.3-1.9a1.5 1.5 0 0 1 1.2-.6h4.3a1.5 1.5 0 0 1 1.2.6L16.65 6h1.6A2.75 2.75 0 0 1 21 8.75v8.5A2.75 2.75 0 0 1 18.25 20H5.75A2.75 2.75 0 0 1 3 17.25Z',
      ...TINT
    }
  ],
  ['circle', { cx: 12, cy: 13, r: 3.5 }],
  ['path', { d: 'M17.5 9.25h.01' }]
])

/** An image. */
export const Image = createIcon('Image', [
  ['rect', { x: 3, y: 4, width: 18, height: 16, rx: 3.5, ...TINT }],
  ['circle', { cx: 8.75, cy: 9.25, r: 1.75 }],
  [
    'path',
    { d: 'M3.5 17.5l4.9-4.9a2 2 0 0 1 2.8 0L16 17.4M14 15.5l1.4-1.4a2 2 0 0 1 2.8 0l2.6 2.6' }
  ]
])

/** Photos, image search. */
export const Photos = createIcon('Photos', [
  ['path', { d: 'M7.5 4h9.5A3 3 0 0 1 20 7v9.5' }],
  ['rect', { x: 3, y: 7, width: 14, height: 13, rx: 3, ...TINT }],
  ['circle', { cx: 7.5, cy: 11.25, r: 1.4 }],
  ['path', { d: 'M3.5 17.5l3.6-3.6a2 2 0 0 1 2.8 0l4.6 4.6' }]
])

/** Image unavailable. */
export const ImageOff = createIcon('ImageOff', [
  ['rect', { x: 3, y: 4, width: 18, height: 16, rx: 3.5, ...TINT }],
  ['path', { d: 'M3.5 17.5l4.9-4.9a2 2 0 0 1 2.8 0L13 14.4M3 3l18 18' }]
])

/** Filter chats. */
export const Filter = createIcon('Filter', [
  [
    'path',
    {
      d: 'M4 5.5A1.5 1.5 0 0 1 5.5 4h13a1.5 1.5 0 0 1 1.1 2.5L14 12.5V19a1 1 0 0 1-1.5.9l-2-1.2a1 1 0 0 1-.5-.9v-5.3L4.4 6.5A1.5 1.5 0 0 1 4 5.5Z',
      ...TINT
    }
  ]
])

/** Fork the chat, fork from a message. */
export const Fork = createIcon('Fork', [
  ['path', { d: 'M7.5 3v5a4.5 4.5 0 0 0 9 0V3M12 3v6' }],
  ['path', { d: 'M10.25 12.5h3.5v7.25a1.75 1.75 0 0 1-3.5 0Z', ...TINT }]
])

/** A branch, its own worktree. */
export const Branch = createIcon('Branch', [
  ['path', { d: 'M8 21.5V7.5M8 16.5c0-3.6 2.4-6 6-6' }],
  ['path', { d: 'M14 10.5C14 7 16.3 4.8 19.75 4.75 19.7 8.2 17.5 10.5 14 10.5Z', ...TINT }],
  ['path', { d: 'M8 7.5C8 5.3 6.5 3.8 4.2 3.75 4.25 6 5.7 7.5 8 7.5Z', ...TINT }]
])

/** Pull request open. */
export const PullRequest = createIcon('PullRequest', [
  ['circle', { cx: 6.5, cy: 5.5, r: 2.25, ...TINT }],
  ['circle', { cx: 6.5, cy: 18.5, r: 2.25, ...TINT }],
  ['path', { d: 'M6.5 7.75v8.5' }],
  ['circle', { cx: 17.5, cy: 18.5, r: 2.25, ...TINT }],
  ['path', { d: 'M17.5 16.25V9.5a3 3 0 0 0-3-3H11M13.5 4 11 6.5 13.5 9' }]
])

/** Pull request draft. */
export const PullRequestDraft = createIcon('PullRequestDraft', [
  ['circle', { cx: 6.5, cy: 5.5, r: 2.25, ...TINT }],
  ['circle', { cx: 6.5, cy: 18.5, r: 2.25, ...TINT }],
  ['path', { d: 'M6.5 7.75v8.5' }],
  ['circle', { cx: 17.5, cy: 18.5, r: 2.25, ...TINT }],
  ['path', { d: 'M17.5 13v.01M17.5 9.5v.01M17.5 6v.01' }]
])

/** Pull request closed. */
export const PullRequestClosed = createIcon('PullRequestClosed', [
  ['circle', { cx: 6.5, cy: 5.5, r: 2.25, ...TINT }],
  ['circle', { cx: 6.5, cy: 18.5, r: 2.25, ...TINT }],
  ['path', { d: 'M6.5 7.75v8.5' }],
  ['circle', { cx: 17.5, cy: 18.5, r: 2.25, ...TINT }],
  ['path', { d: 'M17.5 16.25V11M15.25 4.25l4.5 4.5M19.75 4.25l-4.5 4.5' }]
])

/** Pull request merged. */
export const Merged = createIcon('Merged', [
  ['circle', { cx: 6.5, cy: 5.5, r: 2.25, ...TINT }],
  ['circle', { cx: 17.5, cy: 16.5, r: 2.25, ...TINT }],
  ['path', { d: 'M6.5 7.75V21M6.5 9.5a7 7 0 0 0 7 7h1.75' }]
])
