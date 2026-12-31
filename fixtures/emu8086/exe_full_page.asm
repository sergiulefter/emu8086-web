data segment
a db 496 dup(1)
data ends
code segment
s: mov ax, data
mov ds, ax
db 11 dup(90h)
code ends
end s
