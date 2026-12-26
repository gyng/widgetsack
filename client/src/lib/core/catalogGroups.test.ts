import { describe, expect, it } from 'vitest';
import {
	catalogGroups,
	catalogRows,
	groupWidgets,
	paletteEntry,
	templateLabel
} from './catalogGroups';
import { BUILTIN_TEMPLATE_GROUP, TEMPLATES, getTemplate } from './templates';
import { getMeta, listMetas, metaCategory } from './widget';

const widget = (type: string, category?: string) => ({ type, label: type, category });

describe('groupWidgets', () => {
	it('puts groups and widgets in list order, whatever order they were registered in', () => {
		const groups = groupWidgets([
			widget('old', 'Legacy'),
			widget('loose'),
			widget('text', 'Basics'),
			widget('mine', 'My plugin'),
			widget('extra', 'System'),
			widget('gpu', 'System'),
			widget('readings', 'System')
		]);
		expect(groups.map((g) => [g.name, g.items.map(({ type }) => type).join()])).toEqual([
			['System', 'readings,gpu,extra'],
			['My plugin', 'mine'],
			['Basics', 'text'],
			['Other', 'loose'],
			['Legacy', 'old']
		]);
	});

	it('has a place for every built-in widget', () => {
		const names = groupWidgets(
			listMetas().map((m) => ({ type: m.type, category: metaCategory(m) }))
		).map((g) => g.name);
		expect(names).not.toContain('Other');
		expect(names).toEqual(expect.arrayContaining(['System', 'Controls', 'Basics', 'Legacy']));
	});
});

describe('catalogGroups', () => {
	const template = (id: string, category?: string, sameAs?: string) => ({
		...TEMPLATES[0],
		id,
		category,
		sameAs
	});
	it('lists registered groups first, and built-in templates with the widgets they are about', () => {
		const groups = catalogGroups(
			[widget('gpu', 'System'), widget('ping', 'Network')],
			[
				{
					group: BUILTIN_TEMPLATE_GROUP,
					templates: [
						template('speed', 'Network'),
						template('usage', 'AI'),
						template('loose'),
						template('gpu-again', 'System', 'gpu')
					]
				},
				{ group: 'Network', templates: [template('packed')] }
			]
		);
		expect(
			groups.map((g) => [
				g.name,
				g.own,
				g.types.map((t) => t.type).join(),
				g.templates.map((t) => t.id).join()
			])
		).toEqual([
			['Network', true, '', 'packed'],
			['System', false, 'gpu', ''],
			['Network', false, 'ping', 'speed'],
			['AI', false, '', 'usage'],
			['Other', false, '', 'loose']
		]);
		expect(new Set(groups.map((g) => g.id)).size).toBe(groups.length);
	});

	it('gives every built-in template a group, and leaves out only those a widget stands for', () => {
		expect(TEMPLATES.filter(({ category }) => !category)).toEqual([]);
		for (const { id, sameAs } of TEMPLATES.filter((t) => t.sameAs)) {
			const unit = (getTemplate(id)!.tree() as { unit?: { type?: string } }).unit;
			expect(unit?.type, id).toBe(sameAs);
		}
		expect(getMeta('checklist')).toBeDefined();
	});

	it('puts other styles under what they are a style of, in the same group', () => {
		const names = (rows: ReturnType<typeof catalogRows>): string[] =>
			rows.map((row) => {
				const name = row.type?.type ?? row.template!.id;
				return row.styles.length ? `${name}(${names(row.styles).join()})` : name;
			});
		const types = ['clock', 'analogclock', 'aiusage', 'bar'].map((t) => paletteEntry(getMeta(t)!));
		const builtin = { group: BUILTIN_TEMPLATE_GROUP, templates: TEMPLATES };
		const rows = (name: string, flat?: boolean) =>
			names(
				catalogRows(
					catalogGroups(types, [builtin]).find((g) => g.name === name)!,
					flat
				)
			);
		expect(rows('Time and tasks')).toEqual(['clock(analogclock)']);
		expect(rows('AI')).toEqual(['aiusage(ai-usage-minimal,ai-usage-compact,ai-usage-detailed)']);
		expect(rows('Network')).toEqual(['network(network-inline)', 'data-use']);
		expect(rows('Time and tasks', true)).toEqual(['clock', 'analogclock']);
		expect(rows('Extras')).toContain('clock-jp');
		expect(rows('Legacy')[0]).toBe('bar');
		// Without the widget it is a style of, it is a row.
		const [group] = catalogGroups([types[1]], []);
		expect(names(catalogRows(group))).toEqual(['analogclock']);
	});

	it('names a widget without a label by its type', () => {
		expect(paletteEntry({ type: 'plain' })).toEqual({ type: 'plain', label: 'plain' });
	});

	it('drops from a template’s name what its group says', () => {
		const label = (id: string, group: string) => templateLabel(getTemplate(id)!, group);
		expect(label('ai-usage-compact', 'AI')).toBe('Compact quotas');
		expect(label('local-desktop', 'Legacy')).toBe('Local desktop');
		expect(label('network', 'Network')).toBe('Network speed');
	});
});
