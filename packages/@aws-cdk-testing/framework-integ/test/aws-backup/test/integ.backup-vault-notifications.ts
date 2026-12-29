import * as sns from 'aws-cdk-lib/aws-sns';
import { App, RemovalPolicy, Stack } from 'aws-cdk-lib';
import * as backup from 'aws-cdk-lib/aws-backup';
import { IntegTest } from '@aws-cdk/integ-tests-alpha';

const app = new App();
const stack = new Stack(app, 'cdk-backup-vault-notifications');

const topic = new sns.Topic(stack, 'Topic');

// Default events
new backup.BackupVault(stack, 'DefaultEventsVault', {
  removalPolicy: RemovalPolicy.DESTROY,
  notificationTopic: topic,
});

// Continuous backup, recovery point index, Amazon EKS, log backup and access point events
new backup.BackupVault(stack, 'NewEventsVault', {
  removalPolicy: RemovalPolicy.DESTROY,
  notificationTopic: topic,
  notificationEvents: [
    backup.BackupVaultEvents.CONTINUOUS_BACKUP_INTERRUPTED,
    backup.BackupVaultEvents.RECOVERY_POINT_INDEX_COMPLETED,
    backup.BackupVaultEvents.RECOVERY_POINT_INDEX_DELETED,
    backup.BackupVaultEvents.RECOVERY_POINT_INDEXING_FAILED,
    backup.BackupVaultEvents.EKS_RESTORE_OBJECT_FAILED,
    backup.BackupVaultEvents.EKS_RESTORE_OBJECT_SKIPPED,
    backup.BackupVaultEvents.EKS_BACKUP_OBJECT_FAILED,
    backup.BackupVaultEvents.EKS_RESTORE_MODIFICATION_SUCCESS,
    backup.BackupVaultEvents.EKS_RESTORE_MODIFICATION_FAILED,
    backup.BackupVaultEvents.LOG_BACKUP_PENDING,
    backup.BackupVaultEvents.LOG_BACKUP_CAPTURING,
    backup.BackupVaultEvents.LOG_BACKUP_NOT_CAPTURING,
    backup.BackupVaultEvents.LOG_BACKUP_UNKNOWN,
    backup.BackupVaultEvents.LOG_BACKUP_RANGE_BREAK,
    backup.BackupVaultEvents.ACCESS_POINT_AVAILABLE,
    backup.BackupVaultEvents.ACCESS_POINT_CREATION_FAILED,
    backup.BackupVaultEvents.ACCESS_POINT_DELETED,
    backup.BackupVaultEvents.ACCESS_POINT_DELETION_FAILED,
    backup.BackupVaultEvents.ACCESS_POINT_EXPIRED,
    backup.BackupVaultEvents.ACCESS_POINT_DISASSOCIATED,
  ],
});

new IntegTest(app, 'cdk-integ-backup-vault-notifications', {
  testCases: [stack],
});

app.synth();
