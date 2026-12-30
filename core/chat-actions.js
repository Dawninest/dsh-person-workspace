const advance = '(?:(?:直接|继续)?(?:推进(?:到)?(?:下一步|下一阶段|开发(?:阶段)?)|(?:进入|进行)(?:下一步|下一阶段|开发(?:阶段)?)|(?:开始|启动)开发(?:规划)?))'
const join = '(?:[,、;]?(?:并且|然后|并|再|后)?[,]?)'
const earlier = '(?:(?:我们|刚才|之前|此前|前面|上面|当前|本轮|本次|已确认|已经确认|这条|这版|这份|讨论(?:过)?|聊(?:好|过)?|的){0,9})'
const ui = '(?:UI(?:设计(?:方案)?|方案)|(?:界面|视觉)(?:设计(?:方案)?|方案))'
const req = '(?:需求(?:草稿|说明)?(?:和验收条件)?)'
const summarize = '(?:总结|整理|归纳)(?:一下)?'
const create = '(?:创建|新建|登记|提交)(?:一条|一个|这条)?(?:到|为|成)?(?:GitHub(?:Issue)?|Issue)'
const version = '(?:[,、]?(?:并)?(?:排入|排到|加入|放到|关联到)(v\\d+\\.\\d+\\.\\d+))?'

const summarizeUi = new RegExp(
  '^(?:(?:把|将)?' + summarize + earlier + ui + '(?:结论|讨论|要点)?|' +
  '(?:把|将)' + earlier + ui + summarize + '|' +
  '(?:根据|按(?:照)?)(?:刚才|之前|前面|上面|本轮)(?:的)?讨论(?:的内容)?[,、]?(?:生成|整理成|出一版)' + ui + ')' +
  '(?:归档|整理成方案)?(?:' + join + '(' + advance + '))?(?:吧)?$', 'i',
)
const confirmUi = new RegExp(
  '^(?:(?:确认|通过)' + earlier + ui + '(?:' + join + advance + ')?|' +
  '(?:按(?:照)?|以)' + earlier + ui + '(?:为准|来)?' + join + advance + '|' +
  earlier + ui + '(?:没问题|可以了|通过|OK)' + join + advance + ')(?:吧)?$', 'i',
)
const editUi = new RegExp('^(?:更新|修改|调整|重新生成)' + earlier + ui + '(?:' + join + '(' + advance + '))?$', 'i')
const summarizeReq = new RegExp(
  '^(?:(?:把|将)?' + summarize + earlier + req + '|(?:把|将)' + earlier + req + summarize + ')' +
  '(?:' + join + '(?:(' + create + ')' + version + '|(' + advance + ')))?(?:吧)?$', 'i',
)
const publishReq = new RegExp(
  '^(?:(?:确认(?:这条需求|这份草稿|需求草稿)?' + join + ')?' + create + '|' +
  '(?:把|将)' + earlier + req + create + ')' + version + '(?:吧)?$', 'i',
)
const editReq = new RegExp('^(?:更新|修改|调整|重新整理)' + earlier + '需求草稿$', 'i')

// Only the latest owner message can authorize a transition. Model replies,
// quoted examples, questions and tentative statements stay in discussion.
export function chatAction(message) {
  const text = message.normalize('NFKC').replace(/\s/g, '').replace(/[。!]+$/, '')
  if (/[?？]|(?:好吗|行吗|能吗|呢|怎么样)$|(?:要不要|是否|可不可以)/.test(text)) return
  const command = text.replace(/^(?:好(?:的)?[,、])?(?:(?:请|帮我|麻烦|那就|先|直接)){0,3}/, '')
  const [request, ...details] = command.split(':')
  const separate = !details.length
  const hold = /(?:先别|暂不|暂缓|不要|不用|别|不必|无需|不)(?:自动|直接|现在|再)?(?:推进|进入开发|开始开发|启动开发|提交|创建|登记|写入)/i.test(text)
  const design = summarizeUi.exec(request) || editUi.exec(request)
  if (design) return { kind: 'uiDesign', advance: !!design[1] && !hold }
  if (separate && !hold && confirmUi.test(request)) return { kind: 'uiConfirm' }
  const requirement = summarizeReq.exec(request)
  if (requirement) return { kind: 'requirements', publish: !!requirement[1] && !hold, version: requirement[2]?.toLowerCase() }
  if (editReq.test(request)) return { kind: 'requirements' }
  const publish = separate && !hold && publishReq.exec(request)
  if (publish) return { kind: 'publishRequirement', version: publish[1]?.toLowerCase() }
}
