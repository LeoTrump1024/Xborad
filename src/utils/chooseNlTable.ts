import { h } from 'vue'
import { NSelect, type DialogApi } from 'naive-ui'

export function tableChooser(dialog: DialogApi) {
  return (entity: string, names: string[], comments: Record<string, string>) =>
    new Promise<string>(resolve => {
      const modal = dialog.create({
        title: '请选择“' + entity + '”对应的表',
        content: () => h(NSelect, {
          filterable: true,
          placeholder: '按表名或注释搜索',
          options: names.map(value => ({ value, label: [value, comments[value]].filter(Boolean).join(' · ') })),
          onUpdateValue: (value: string) => {
            resolve(value)
            modal.destroy()
          },
        }),
        onAfterLeave: () => resolve(''),
      })
    })
}
