import { describe, expect, it } from 'vitest'
import { buildDeleteRowSql, buildInsertRowSql, buildUpdateRowSql } from '../sqlCrud'
import type { DbColumnInfo } from '@shared/types'

describe('SQL CRUD Builder', () => {
  const colsWithPk: DbColumnInfo[] = [
    { name: 'user_id', type: 'bigint', nullable: false, isPrimaryKey: true },
    { name: 'post_id', type: 'bigint', nullable: false, isPrimaryKey: true },
    { name: 'remark', type: 'varchar(64)', nullable: true, isPrimaryKey: false }
  ]

  it('builds UPDATE using composite primary keys and handles NULL + quotes', () => {
    const sql = buildUpdateRowSql(
      'mysql',
      'pig',
      'sys_user_post',
      { user_id: 1, post_id: 2, remark: 'old' },
      { remark: "O'Reilly", post_id: 3 },
      colsWithPk
    )
    expect(sql).toBe(
      "UPDATE `pig`.`sys_user_post` SET `remark` = 'O''Reilly', `post_id` = 3 WHERE `user_id` = 1 AND `post_id` = 2 LIMIT 1;"
    )
  })

  it('builds DELETE and INSERT statements safely', () => {
    const delSql = buildDeleteRowSql(
      'postgres',
      'public',
      'users',
      { id: 10, name: null },
      [{ name: 'id', type: 'int', nullable: false, isPrimaryKey: true }]
    )
    expect(delSql).toBe('DELETE FROM "public"."users" WHERE "id" = 10;')

    const insSql = buildInsertRowSql('mysql', 'pig', 'sys_user_post', {
      user_id: 1,
      post_id: 5,
      remark: null
    })
    expect(insSql).toBe(
      'INSERT INTO `pig`.`sys_user_post` (`user_id`, `post_id`, `remark`) VALUES (1, 5, NULL);'
    )
  })
})
