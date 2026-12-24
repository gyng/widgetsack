// For tests that work with what is inside the Add list's groups, which start closed.
export const openCatalogGroups = (): void =>
	localStorage.setItem(
		'widgetsack.palette.collapsed',
		JSON.stringify(
			['System', 'Time and tasks', 'Network', 'AI', 'Controls', 'Basics'].map((g) => `group:${g}`)
		)
	);
