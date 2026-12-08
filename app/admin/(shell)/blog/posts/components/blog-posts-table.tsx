'use client'

import { getBookingTimezone } from "@/lib/utils/timezone"
import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  MoreHorizontal,
  Edit,
  Trash2,
  Eye,
  Star,
  Archive,
  FileText,
  ExternalLink,
} from "lucide-react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { toast } from "sonner"
import { BlogPostWithRelations, deleteBlogPost, toggleBlogPostFeatured, toggleBlogPostStatus } from "../actions"
import { unwrapAdminResult } from '@/lib/admin/actions/unwrap'
import { BulkActionsBar } from "./bulk-actions-bar"
import { EmptyState } from "@/components/ui/empty-state"

interface BlogPostsTableProps {
  posts: BlogPostWithRelations[]
}

function getStatusBadgeVariant(status: string | null) {
  switch (status) {
    case 'published': return 'default'
    case 'draft': return 'secondary'
    case 'archived': return 'outline'
    default: return 'secondary'
  }
}

function formatDate(dateStr: string | null) {
  if (!dateStr) return '-'
  return new Date(dateStr).toLocaleDateString('en-US', { timeZone: getBookingTimezone(), 
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

export function BlogPostsTable({ posts }: BlogPostsTableProps) {
  const router = useRouter()
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(new Set(posts.map(p => p.id)))
    } else {
      setSelectedIds(new Set())
    }
  }

  const handleSelectPost = (id: string, checked: boolean) => {
    const newSelected = new Set(selectedIds)
    if (checked) {
      newSelected.add(id)
    } else {
      newSelected.delete(id)
    }
    setSelectedIds(newSelected)
  }

  const isAllSelected = posts.length > 0 && selectedIds.size === posts.length
  const isIndeterminate = selectedIds.size > 0 && !isAllSelected

  const handleDelete = async () => {
    if (!deletingId) return
    try {
      unwrapAdminResult(await deleteBlogPost(deletingId))
      toast.success("Blog post deleted successfully")
      router.refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to delete post")
    } finally {
      setDeletingId(null)
    }
  }

  const handleToggleStatus = async (id: string, currentStatus: string | null) => {
    setTogglingId(id)
    try {
      const newStatus = currentStatus === 'published' ? 'draft' : 'published'
      unwrapAdminResult(await toggleBlogPostStatus(id, newStatus as 'draft' | 'published'))
      toast.success(`Post ${newStatus === 'published' ? 'published' : 'unpublished'} successfully`)
      router.refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update post status")
    } finally {
      setTogglingId(null)
    }
  }

  const handleToggleFeatured = async (id: string, isFeatured: boolean) => {
    try {
      unwrapAdminResult(await toggleBlogPostFeatured(id, isFeatured))
      toast.success(`Post ${isFeatured ? 'featured' : 'unfeatured'} successfully`)
      router.refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update featured status")
    }
  }

  const handleArchive = async (id: string) => {
    try {
      unwrapAdminResult(await toggleBlogPostStatus(id, 'archived'))
      toast.success("Post archived successfully")
      router.refresh()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to archive post")
    }
  }

  return (
    <>
      <div className="space-y-4">
        {selectedIds.size > 0 && (
          <BulkActionsBar
            selectedCount={selectedIds.size}
            selectedIds={Array.from(selectedIds)}
            onClearSelection={() => setSelectedIds(new Set())}
          />
        )}
        <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[50px]">
                <Checkbox
                  checked={isAllSelected ? true : isIndeterminate ? "indeterminate" : false}
                  onCheckedChange={handleSelectAll}
                  aria-label="Select all"
                  className="translate-y-[2px]"
                />
              </TableHead>
              <TableHead>Title</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Author</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-center">Featured</TableHead>
              <TableHead className="text-right">Views</TableHead>
              <TableHead>Published</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {posts.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="h-[400px] p-0">
                  <EmptyState
                    icon={FileText}
                    title="No Blog Posts Found"
                    description="There are no blog posts matching your current filters. Try adjusting your search criteria."
                  />
                </TableCell>
              </TableRow>
            ) : (
              posts.map((post) => (
                <TableRow key={post.id}>
                  <TableCell>
                    <Checkbox
                      checked={selectedIds.has(post.id)}
                      onCheckedChange={(checked) => handleSelectPost(post.id, checked as boolean)}
                      aria-label="Select post"
                      className="translate-y-[2px]"
                    />
                  </TableCell>
                  <TableCell className="font-medium max-w-[250px]">
                    <div>
                      <p className="truncate">{post.title}</p>
                      <p className="text-sm text-muted-foreground truncate">{post.slug}</p>
                    </div>
                  </TableCell>
                  <TableCell>
                    {post.category ? (
                      <Badge variant="secondary">{post.category.name}</Badge>
                    ) : (
                      <span className="text-muted-foreground">-</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <span className="text-sm">
                      {post.author?.full_name || post.author?.email || '-'}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge variant={getStatusBadgeVariant(post.status)}>
                      {post.status || 'draft'}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-center">
                    <span className="text-sm text-muted-foreground">
                      {post.is_featured ? 'Yes' : 'No'}
                    </span>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Eye className="h-3 w-3 text-muted-foreground" />
                      <span className="text-sm">{post.view_count || 0}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <span className="text-sm">{formatDate(post.published_at)}</span>
                  </TableCell>
                  <TableCell className="text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" className="h-8 w-8 p-0">
                          <span className="sr-only">Open menu</span>
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuLabel>Actions</DropdownMenuLabel>
                        <DropdownMenuItem asChild>
                          <Link href={`/admin/blog/posts/${post.id}/edit`}>
                            <Edit className="mr-2 h-4 w-4" />
                            Edit Post
                          </Link>
                        </DropdownMenuItem>
                        {post.status === 'published' && (
                          <DropdownMenuItem asChild>
                            <a href={`/blog/${post.slug}`} target="_blank" rel="noopener noreferrer">
                              <ExternalLink className="mr-2 h-4 w-4" />
                              View Page
                            </a>
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => handleToggleStatus(post.id, post.status)}
                          disabled={togglingId === post.id}
                        >
                          <Star className="mr-2 h-4 w-4" />
                          {post.status === 'published' ? 'Unpublish' : 'Publish'}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => handleToggleFeatured(post.id, !post.is_featured)}
                        >
                          <Star className="mr-2 h-4 w-4" />
                          {post.is_featured ? 'Remove Featured' : 'Mark as Featured'}
                        </DropdownMenuItem>
                        {post.status !== 'archived' && (
                          <DropdownMenuItem
                            onClick={() => handleArchive(post.id)}
                          >
                            <Archive className="mr-2 h-4 w-4" />
                            Archive
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive"
                          onClick={() => setDeletingId(post.id)}
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
        </div>
      </div>

      <AlertDialog open={!!deletingId} onOpenChange={() => setDeletingId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Blog Post</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this blog post? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
