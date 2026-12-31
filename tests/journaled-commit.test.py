import copy
import importlib.util
from pathlib import Path
import unittest
spec=importlib.util.spec_from_file_location('commit',Path(__file__).parents[1]/'scripts/journaled-commit.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
P='projects/demo-recovery/databases/(default)/documents/'
class CommitTest(unittest.TestCase):
    def test_one_atomic_commit_preserves_original_operations_and_preconditions(self):
        body={'transaction':'example','writes':[{'delete':P+'retailerTags/a','currentDocument':{'exists':True}}]}
        original=copy.deepcopy(body);calls=[]
        m.journaled_commit('demo-recovery',body,lambda path,data:calls.append((path,data)))
        self.assertEqual(body,original);self.assertEqual(len(calls),1)
        path,data=calls[0];self.assertEqual(path,':commit');self.assertEqual(data['transaction'],'example')
        self.assertEqual(data['writes'][0],body['writes'][0]);self.assertEqual(len(data['writes']),3)
        marker,active=data['writes'][1:]
        self.assertEqual(marker['updateTransforms'][0]['appendMissingElements']['values'],[{'referenceValue':P+'retailerTags/a'}])
        self.assertEqual(marker['update']['fields']['nonce'],active['update']['fields']['nonce'])
        self.assertEqual(active['update']['fields']['marker']['referenceValue'],marker['update']['name'])
        self.assertNotIn('updateMask',active)
    def test_other_projects_and_reserved_paths_are_rejected_before_commit(self):
        for name in ['projects/other/databases/(default)/documents/a/b',P+'backupDirty/a',P+'a']:
            calls=[]
            with self.assertRaises(ValueError):m.journaled_commit('demo-recovery',{'writes':[{'delete':name}]},lambda *args:calls.append(args))
            self.assertEqual(calls,[])
    def test_leaves_space_for_two_tracking_writes(self):
        with self.assertRaises(ValueError):m.journaled_commit('demo-recovery',{'writes':[{'delete':P+'a/b'}]*499},lambda *args:None)
if __name__=='__main__':unittest.main()
