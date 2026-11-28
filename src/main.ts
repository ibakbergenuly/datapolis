import { World } from './world/index';
import { boot } from './legacy/app.js';
World.prepare().then(boot);
