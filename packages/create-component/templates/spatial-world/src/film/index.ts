/**
 * 你的片子从这里开始写。整部片怎么排，看下面这张幕表就够：一行一幕，一幕一个文件，enter 是怎么换进来。
 * 现在放的是十几秒的占位，短是为了看清怎么接；真做片子，一幕十到四十秒。换掉这三幕就是你的片子，加一幕是新建一个文件、这里加一行。
 */
import {createFilm} from '../stage/scenes';
import {chase, marble} from './chase';
import {inside} from './inside';
import {AURORA, lake} from './lake';
import {HANGING} from './ribbons';
import {voice} from './voice';

export const world = createFilm({
  title: '一颗弹珠', description: '桌上滚下来一颗弹珠，里面的丝带是一片极光。', voice,
  fonts: ['title.woff2'],                                // 标题字，createText 里写 family: 'title'。换一款，就换掉 public/ 里这个文件
  scenes: [
    {scene: chase},                                      // 跟拍：贴着弹珠一路滚下来，停在碗里
    {scene: inside, enter: {through: marble}},           // 穿行：钻进弹珠，绕着丝带飞
    {scene: lake, enter: {same: [HANGING, AURORA], takes: 3.4}},     // 机位几乎不动：丝带就是极光，天自己黑下来
  ],
});
