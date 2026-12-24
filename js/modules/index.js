// modules/index.js — the list of screens in the app.
//
// To add a new tracker later: copy modules/_template.js, give it a new id,
// import it here, and add it to the array. It shows up in the sidebar and
// under "More" automatically, and its data syncs with no extra work.

import * as today from './today.js';
import * as tasks from './tasks.js';
import * as calendar from './calendar.js';
import * as food from './food.js';
import * as money from './money.js';
import * as habits from './habits.js';
import * as chores from './chores.js';
import * as school from './school.js';
import * as workouts from './workouts.js';
import * as search from './search.js';
import * as notes from './notes.js';
import * as health from './health.js';
import * as buylater from './buylater.js';
import * as skills from './skills.js';
import * as settings from './settings.js';
import * as more from './more.js';

// Tasks is part of Calendar now (Calendar → To-do); its module still provides the task functions.
export const modules = [today, search, calendar, school, food, money, buylater, chores, habits, workouts, skills, health, notes, settings, more];
export const byId = Object.fromEntries(modules.map(m => [m.id, m]));
