"""Copy/Move destination: one folder tree with New Folder; expanded folders do not flash on refresh.
Source checks only; the behaviour was exercised in a real Chromium run and is covered by the E2E."""
from pathlib import Path
import unittest
ROOT=Path(__file__).resolve().parents[2]
def source(path):return (ROOT/path).read_text(encoding='utf-8')
class FolderPickerTree(unittest.TestCase):
    def test_one_tree_component_serves_both_dialogs(self):
        tree=source('YrmPanel/wwwroot/js/folder-tree.js')
        panel=source('YrmPanel/wwwroot/js/panel.js')
        self.assertIn('window.yrmFolderTree = {create, key};',tree)
        self.assertIn("choose.addEventListener('click', () => void select(node.dataset.folderPath));",tree)   # a click selects, never navigates
        self.assertIn('async function newFolder()',tree)
        self.assertEqual(panel.count('window.yrmFolderTree.create('),2)   # New Folder dialog and Copy/Move picker
        for gone in ('createFolderTreeNode','expandFolderTreeNode','revealFolderTree','folderTreeData','folderLocationRequest'):
            self.assertNotIn(gone,panel)
        self.assertLess(source('YrmPanel/Pages/Shared/_Layout.cshtml').index('folder-tree.js'),
                        source('YrmPanel/Pages/Shared/_Layout.cshtml').index('/js/panel.js'))
    def test_copy_move_dialog_has_the_tree_and_new_folder(self):
        view=source('YrmPanel/Pages/Files.cshtml')
        self.assertIn('id="yrm-b12-action-tree" class="explorer-tree yrm-create-location-tree yrm-b12-action-tree" role="tree"',view)
        self.assertIn('id="yrm-b12-action-new-folder" hidden>New Folder</button>',view)
        panel=source('YrmPanel/wwwroot/js/panel.js')
        self.assertIn('function pickDestination(data, error)',panel)
        self.assertIn('if (create) create.disabled=!data.canManage;',panel)
        self.assertIn('copy ? "Copy here" : "Move here"',panel)
        self.assertNotIn('Parent folder',panel)
        self.assertNotIn('yrm-b12-action-tree>.explorer-tree-item',source('YrmPanel/wwwroot/css/v1-stability.css'))
    def test_make_folder_answers_in_json_and_leaves_no_notice(self):
        model=source('YrmPanel/Pages/Files.cshtml.cs')
        body=model[model.index('public IActionResult OnPostMakeFolder(string? parent, string? name)'):model.index('public async Task<IActionResult> OnPostCreateAsync(')]
        self.assertIn('_files.IsManaged(FileManagerService.Absolute(relative))',body)
        self.assertIn('_files.CreateFolder("system", relative, name);',body)
        self.assertIn('return BadRequest(new { error = FileManagerService.SafeError(ex) });',body)
        self.assertNotIn('Notice',body)
        self.assertIn("'/Files?handler=MakeFolder'",source('YrmPanel/wwwroot/js/folder-tree.js'))
    def test_open_folders_are_set_aside_and_put_back_without_a_flash(self):
        tree=source('YrmPanel/wwwroot/js/v1-tree-navigation.js')
        for needed in ('const kept = new Map();','function setAside()','async function refreshHost(host, path, depth)',
                       "window.addEventListener('yrm-panel:files-view-updating', setAside);",'row.after(preview);'):
            self.assertIn(needed,tree)
        panel=source('YrmPanel/wwwroot/js/panel.js')
        self.assertEqual(panel.count("new Event('yrm-panel:files-view-updating')"),2)  # before the old view is stored away, and in reconcile
if __name__=='__main__':unittest.main()
